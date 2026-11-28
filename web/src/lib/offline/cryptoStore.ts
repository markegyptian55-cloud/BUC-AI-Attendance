export interface EncryptedPayload {
  iv: number[];
  ciphertext: number[];
}

function getSubtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error('Web Crypto API (SubtleCrypto) is unavailable in this environment.');
  }
  return s;
}

export async function generateNonExtractableAesKey(): Promise<CryptoKey> {
  return getSubtle().generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJsonWithKey<T>(key: CryptoKey, data: T): Promise<EncryptedPayload> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const buf = await getSubtle().encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(buf)),
  };
}

export async function decryptJsonWithKey<T>(key: CryptoKey, payload: EncryptedPayload): Promise<T> {
  const iv = new Uint8Array(payload.iv);
  const cipher = new Uint8Array(payload.ciphertext);
  const plainBuf = await getSubtle().decrypt({ name: 'AES-GCM', iv }, key, cipher);
  const json = new TextDecoder().decode(plainBuf);
  return JSON.parse(json) as T;
}

const DB_NAME = 'buc_operator_vault_v2';
const DB_VERSION = 1;
const STORE_KEYS = 'keystore';
const STORE_SNAPSHOT = 'snapshots';
const STORE_OUTBOX = 'outbox';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KEYS)) db.createObjectStore(STORE_KEYS);
      if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) db.createObjectStore(STORE_SNAPSHOT);
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function awaitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let vaultKeyPromise: Promise<CryptoKey> | null = null;

export function getOrCreateVaultKey(): Promise<CryptoKey> {
  if (!vaultKeyPromise) {
    vaultKeyPromise = (async () => {
      const db = await openVaultDb();
      try {
        const txRead = db.transaction(STORE_KEYS, 'readonly');
        const existing = await idbReq<CryptoKey | undefined>(
          txRead.objectStore(STORE_KEYS).get('primary_aes_key')
        );
        await awaitTx(txRead);
        if (existing) return existing;

        const created = await generateNonExtractableAesKey();
        const txWrite = db.transaction(STORE_KEYS, 'readwrite');
        txWrite.objectStore(STORE_KEYS).put(created, 'primary_aes_key');
        await awaitTx(txWrite);
        return created;
      } finally {
        db.close();
      }
    })().catch((err) => {
      vaultKeyPromise = null;
      throw err;
    });
  }
  return vaultKeyPromise;
}

export async function saveEncryptedSnapshot<T>(slot: string, data: T): Promise<number> {
  const key = await getOrCreateVaultKey();
  const payload = await encryptJsonWithKey(key, data);
  const db = await openVaultDb();
  try {
    const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
    tx.objectStore(STORE_SNAPSHOT).put(payload, slot);
    await awaitTx(tx);
    return payload.ciphertext.length;
  } finally {
    db.close();
  }
}

export async function loadEncryptedSnapshot<T>(slot: string): Promise<T | null> {
  const db = await openVaultDb();
  let payload: EncryptedPayload | undefined;
  try {
    const tx = db.transaction(STORE_SNAPSHOT, 'readonly');
    payload = await idbReq<EncryptedPayload | undefined>(tx.objectStore(STORE_SNAPSHOT).get(slot));
    await awaitTx(tx);
  } finally {
    db.close();
  }
  if (!payload) return null;
  const key = await getOrCreateVaultKey();
  return decryptJsonWithKey<T>(key, payload);
}

export async function appendEncryptedOutbox<T>(id: string, record: T): Promise<void> {
  const key = await getOrCreateVaultKey();
  const payload = await encryptJsonWithKey(key, record);
  const db = await openVaultDb();
  try {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put({ id, createdAt: Date.now(), payload });
    await awaitTx(tx);
  } finally {
    db.close();
  }
}

export async function listEncryptedOutbox<T>(): Promise<Array<{ id: string; data: T }>> {
  const db = await openVaultDb();
  let rows: Array<{ id: string; createdAt: number; payload: EncryptedPayload }> = [];
  try {
    const tx = db.transaction(STORE_OUTBOX, 'readonly');
    rows = await idbReq(tx.objectStore(STORE_OUTBOX).getAll());
    await awaitTx(tx);
  } finally {
    db.close();
  }
  if (!rows.length) return [];
  const key = await getOrCreateVaultKey();
  rows.sort((a, b) => a.createdAt - b.createdAt);
  const out: Array<{ id: string; data: T }> = [];
  for (const row of rows) {
    out.push({ id: row.id, data: await decryptJsonWithKey<T>(key, row.payload) });
  }
  return out;
}

export async function removeOutboxEntry(id: string): Promise<void> {
  const db = await openVaultDb();
  try {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).delete(id);
    await awaitTx(tx);
  } finally {
    db.close();
  }
}

export async function clearOperatorVault(): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  const db = await openVaultDb();
  try {
    const tx = db.transaction([STORE_SNAPSHOT, STORE_OUTBOX], 'readwrite');
    tx.objectStore(STORE_SNAPSHOT).clear();
    tx.objectStore(STORE_OUTBOX).clear();
    await awaitTx(tx);
  } finally {
    db.close();
  }
}
