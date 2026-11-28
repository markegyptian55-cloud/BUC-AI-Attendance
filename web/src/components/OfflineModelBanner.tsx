'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { CloudOff, Cpu, RefreshCw, Wifi } from 'lucide-react';
import { useLang } from '@/components/LanguageProvider';

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function OfflineModelBanner({
  queuedCount = 0,
  onSyncNow,
}: {
  queuedCount?: number;
  onSyncNow?: () => void;
}) {
  const { t } = useLang();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );
  const [modelsReady, setModelsReady] = useState(false);

  useEffect(() => {
    const checkCache = async () => {
      if (!('caches' in window)) return;
      try {
        const hit1 = await caches.match('/models/det_500m.onnx');
        const hit2 = await caches.match('/models/w600k_mbf.onnx');
        if (hit1 && hit2) setModelsReady(true);
      } catch {
        // Ignore cache inspection error
      }
    };
    void checkCache();
    const timer = setInterval(checkCache, 4000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
          online
            ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
            : 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]'
        }`}
      >
        {online ? <Wifi className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
        {online ? t('onlineSynced') : t('offlineMode')}
      </span>

      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
          modelsReady
            ? 'border-[#D8D1C3] bg-[#FFFDF8] text-[#14213D]'
            : 'border-[#F29B4A] bg-[#FFF3E6] text-[#994606]'
        }`}
      >
        <Cpu className="h-3.5 w-3.5" />
        {modelsReady ? t('modelsCached') : t('modelsCaching')}
      </span>

      {queuedCount > 0 && (
        <button
          type="button"
          onClick={onSyncNow}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#B5570B] bg-[#B5570B] px-2.5 py-1 font-semibold text-white hover:bg-[#994606]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span className="tabular-nums">{queuedCount}</span> {t('syncNow')}
        </button>
      )}
    </div>
  );
}
