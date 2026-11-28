'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Camera,
  CheckCircle2,
  DatabaseBackup,
  Mic,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Upload,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalNav } from '@/components/PortalNav';
import { StatusBadge, toneForEnrollment, toneForWarning } from '@/components/StatusBadge';
import { CapturedPoseSample, FaceEnrollCamera } from '@/components/FaceEnrollCamera';
import { ByteTracker } from '@/lib/vision/bytetrack';
import { BBox, VISION_CONFIG } from '@/lib/vision/config';
import { CrossingDebouncer, detectLineCrossing, VirtualLineConfig } from '@/lib/vision/lineCrossing';
import { detectAndEmbedFaces, detectBodyPersons, preloadBodyModel } from '@/lib/vision/modelLoader';
import {
  countOfflineOutbox,
  evaluateOfflineCrossing,
  flushOfflineOutbox,
  loadOfflinePack,
  OperatorOfflinePack,
  queueOfflineCrossing,
  syncOfflinePack,
} from '@/lib/offline/gateOfflineDb';
import { useLang } from '@/components/LanguageProvider';
import type { Database } from '@/types/supabase';

interface ScanOutcome {
  timestamp: string;
  event_type: 'entry' | 'exit';
  offline: boolean;
  access_granted: boolean;
  recognition_status: string;
  similarity: number;
  denial_reason: string | null;
  debounced?: boolean;
  student: {
    id: string;
    full_name: string;
    university_student_number: string;
    enrollment_status: string;
    attendance_points: number;
    warning_level: string;
  } | null;
  attendance?: {
    status: string;
    minutes_late: number;
    points_deducted: number;
    total_duration_minutes?: number;
  } | null;
}

export function OperatorPortalClient({
  userId,
  userEmail,
  userName,
  role,
  cameras,
  courses,
  sessions,
}: {
  userId: string;
  userEmail: string;
  userName: string;
  role: Database['public']['Enums']['user_role'];
  cameras: Array<Database['public']['Tables']['camera_devices']['Row'] & { classrooms?: { room_number: string } | null }>;
  courses: Database['public']['Tables']['courses']['Row'][];
  sessions: Array<Database['public']['Tables']['class_sessions']['Row'] & { courses?: { course_code: string; course_name: string } | null; classrooms?: { room_number: string } | null }>;
}) {
  const supabase = createClient();
  const { t } = useLang();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameInputRef = useRef<HTMLInputElement | null>(null);
  const idCardInputRef = useRef<HTMLInputElement | null>(null);
  const trackerRef = useRef(new ByteTracker({ minHits: 1, maxTimeLost: 12 }));
  const debouncerRef = useRef(new CrossingDebouncer(300_000));
  const inFlightScanRef = useRef(false);

  const [locationFilter, setLocationFilter] = useState<'gate' | 'classroom'>('gate');
  const filteredCameras = cameras.filter((c) => c.location_type === locationFilter);
  const [selectedCameraId, setSelectedCameraId] = useState<string>(cameras[0]?.id ?? '');
  const activeCamera =
    cameras.find((c) => c.id === selectedCameraId) ?? filteredCameras[0] ?? cameras[0] ?? null;

  const [autoScan, setAutoScan] = useState(false);
  const [bodyTrackMode, setBodyTrackMode] = useState(false);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [lineConfig, setLineConfig] = useState<VirtualLineConfig>({
    p1: { x: 0.1, y: 0.52 },
    p2: { x: 0.9, y: 0.52 },
    entryVector: { x: 0, y: 1 },
  });

  const [offlinePack, setOfflinePack] = useState<OperatorOfflinePack | null>(null);
  const [packInfo, setPackInfo] = useState<string>('Not cached yet');
  const [queuedCount, setQueuedCount] = useState(0);
  const [scanBusy, setScanBusy] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ScanOutcome | null>(null);
  const [recentFeed, setRecentFeed] = useState<ScanOutcome[]>([]);
  const [cameraStatus, setCameraStatus] = useState('Initializing scanner camera...');

  // Provisional ID-card registration drawer state
  const [showRegister, setShowRegister] = useState(false);
  const [regIdNum, setRegIdNum] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDept, setRegDept] = useState('Business Informatics');
  const [regYear, setRegYear] = useState(1);
  const [regCourses, setRegCourses] = useState<string[]>(courses.slice(0, 1).map((c) => c.id));
  const [regPoses, setRegPoses] = useState<CapturedPoseSample[]>([]);
  const [idOcrStatus, setIdOcrStatus] = useState<string | null>(null);
  const [idCardBlob, setIdCardBlob] = useState<Blob | null>(null);
  const [lastEnrolledVec, setLastEnrolledVec] = useState<number[] | null>(null);
  const [regBanner, setRegBanner] = useState<string | null>(null);
  const [regError, setRegError] = useState<string | null>(null);

  const handleSyncPack = useCallback(async () => {
    try {
      const { pack, encryptedBytes } = await syncOfflinePack(supabase, VISION_CONFIG.modelVersion);
      setOfflinePack(pack);
      setPackInfo(
        `AES-GCM Vault: ${pack.students.length} students · ${Math.max(1, Math.round(encryptedBytes / 1024))} KB`
      );
    } catch (err) {
      setPackInfo(err instanceof Error ? err.message : 'Sync failed');
    }
  }, [supabase]);

  const handleFlushOutbox = useCallback(async () => {
    const res = await flushOfflineOutbox(supabase);
    const remaining = await countOfflineOutbox();
    setQueuedCount(remaining);
    if (res.synced > 0 && res.failed === 0) {
      setPackInfo(`Synced ${res.synced} queued crossing(s) to cloud.`);
    } else if (res.failed > 0) {
      setPackInfo(
        `Synced ${res.synced}; ${res.failed} failed (${res.lastError || 'check network'}).`
      );
    }
  }, [supabase]);

  // Sync line overlay & reset ByteTracker cleanly on camera change
  function selectCameraById(nextId: string) {
    setSelectedCameraId(nextId);
    trackerRef.current.reset();
    const cam = cameras.find((c) => c.id === nextId);
    const cfg = cam?.virtual_line_config as
      | { p1?: [number, number]; p2?: [number, number]; entry_vector?: [number, number] }
      | undefined;
    if (cfg?.p1 && cfg?.p2) {
      setLineConfig({
        p1: { x: cfg.p1[0], y: cfg.p1[1] },
        p2: { x: cfg.p2[0], y: cfg.p2[1] },
        entryVector: cfg.entry_vector ? { x: cfg.entry_vector[0], y: cfg.entry_vector[1] } : { x: 0, y: 1 },
      });
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function bootstrapVault() {
      const p = await loadOfflinePack();
      if (!cancelled && p) {
        setOfflinePack(p);
        setPackInfo(`AES-GCM Vault Loaded: ${p.students.length} students`);
      }
      const q = await countOfflineOutbox();
      if (!cancelled) setQueuedCount(q);
      if (!cancelled) await handleSyncPack();
    }
    void bootstrapVault();

    const onOnline = () => {
      void handleFlushOutbox();
    };
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [handleFlushOutbox, handleSyncPack]);

  function switchLocationMode(next: 'gate' | 'classroom') {
    setLocationFilter(next);
    const firstMatch = cameras.find((c) => c.location_type === next);
    if (firstMatch) selectCameraById(firstMatch.id);
  }

  useEffect(() => {
    if (showRegister) {
      // Release main scanner stream temporarily while enrollment camera runs cleanly on mobile WebRTC
      if (videoRef.current?.srcObject) {
        (videoRef.current.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    async function openScannerCam() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
          setCameraStatus('Live Camera Ready');
        }
      } catch {
        setCameraStatus('Camera unavailable — upload frame below to scan');
      }
    }
    openScannerCam();
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [showRegister]);

  async function submitEmbeddingCrossing(
    embeddingVec: number[],
    poseHint: string,
    qualityScore: number,
    eventType: 'entry' | 'exit',
    trackId = 0
  ) {
    if (!activeCamera) return;
    const isOffline = simulateOffline || !navigator.onLine;
    const nowIso = new Date().toISOString();
    const idempotencyKey = crypto.randomUUID();

    if (!isOffline) {
      try {
        const { data, error } = await supabase.rpc('match_and_record_crossing', {
          p_camera_device_id: activeCamera.id,
          p_query_embedding: JSON.stringify(embeddingVec),
          p_model_version: VISION_CONFIG.modelVersion,
          p_event_type: eventType,
          p_track_id: trackId,
          p_quality_score: qualityScore,
          p_idempotency_key: idempotencyKey,
          p_event_timestamp: nowIso,
          p_pose_hint: poseHint,
        });
        if (!error && data) {
          const r = data as unknown as {
            access_granted: boolean;
            recognition_status: string;
            similarity: number;
            denial_reason: string | null;
            debounced?: boolean;
            student: ScanOutcome['student'];
            attendance?: ScanOutcome['attendance'];
          };
          const out: ScanOutcome = {
            timestamp: new Date().toLocaleTimeString(),
            event_type: eventType,
            offline: false,
            access_granted: r.access_granted,
            recognition_status: r.recognition_status,
            similarity: Number(r.similarity ?? 0),
            denial_reason: r.denial_reason,
            debounced: r.debounced,
            student: r.student,
            attendance: r.attendance,
          };
          setLastOutcome(out);
          setRecentFeed((prev) => [out, ...prev.slice(0, 14)]);
          return;
        }
      } catch {
        // Fall through cleanly to offline vault matcher
      }
    }

    // Offline Vault Execution
    const pack = offlinePack ?? (await loadOfflinePack());
    if (!pack) {
      setLastOutcome({
        timestamp: new Date().toLocaleTimeString(),
        event_type: eventType,
        offline: true,
        access_granted: false,
        recognition_status: 'unknown',
        similarity: 0,
        denial_reason: 'OFFLINE_VAULT_EMPTY: Sync encrypted pack before going offline.',
        student: null,
      });
      return;
    }

    const evalRes = evaluateOfflineCrossing(pack, {
      cameraId: activeCamera.id,
      queryEmbedding: embeddingVec,
      poseHint,
      eventType,
    });

    await queueOfflineCrossing({
      idempotency_key: idempotencyKey,
      camera_device_id: activeCamera.id,
      matched_student_id: evalRes.student?.id ?? null,
      offline_similarity: evalRes.similarity,
      query_embedding: !evalRes.student ? embeddingVec : undefined,
      model_version: VISION_CONFIG.modelVersion,
      event_type: eventType,
      track_id: trackId,
      quality_score: qualityScore,
      pose_hint: poseHint,
      event_timestamp: nowIso,
    });
    setQueuedCount(await countOfflineOutbox());

    const out: ScanOutcome = {
      timestamp: new Date().toLocaleTimeString(),
      event_type: eventType,
      offline: true,
      access_granted: evalRes.access_granted,
      recognition_status: evalRes.recognition_status,
      similarity: evalRes.similarity,
      denial_reason: evalRes.denial_reason,
      student: evalRes.student
        ? {
            id: evalRes.student.id,
            full_name: evalRes.student.full_name,
            university_student_number: evalRes.student.university_student_number,
            enrollment_status: evalRes.student.enrollment_status,
            attendance_points: evalRes.student.attendance_points,
            warning_level: evalRes.student.warning_level,
          }
        : null,
      attendance: evalRes.attendance_preview ? { ...evalRes.attendance_preview } : null,
    };
    setLastOutcome(out);
    setRecentFeed((prev) => [out, ...prev.slice(0, 14)]);
  }

  async function executeCrossingRecognition(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    eventType: 'entry' | 'exit',
    trackId = 0,
    filterInBox?: BBox,
    enforceLocalDebounce = false
  ) {
    if (!activeCamera) return;
    const faces = await detectAndEmbedFaces(rgba, width, height, 2, filterInBox);
    if (faces.length === 0) {
      setLastOutcome({
        timestamp: new Date().toLocaleTimeString(),
        event_type: eventType,
        offline: simulateOffline || !navigator.onLine,
        access_granted: false,
        recognition_status: 'unknown',
        similarity: 0,
        denial_reason: 'NO_FACE_DETECTED: Align face toward camera.',
        student: null,
      });
      return;
    }

    const best = faces[0];
    if (enforceLocalDebounce) {
      const quickKey = `${activeCamera.id}:${Math.round(best.embedding[0] * 100)}_${Math.round(best.embedding[1] * 100)}_${Math.round(best.embedding[2] * 100)}`;
      if (!debouncerRef.current.shouldEmit(quickKey, eventType, Date.now())) {
        return;
      }
    }
    await submitEmbeddingCrossing(
      Array.from(best.embedding),
      best.quality.pose,
      best.quality.qualityScore,
      eventType,
      trackId
    );
  }

  const autoTickRef = useRef<() => Promise<void>>(null);
  useEffect(() => {
    autoTickRef.current = async () => {
      if (!videoRef.current || scanBusy || inFlightScanRef.current) return;
      const video = videoRef.current;
      if (video.readyState < 2) return;
      inFlightScanRef.current = true;
      try {
        const w = video.videoWidth || 640;
        const h = video.videoHeight || 480;
        const canvas = frameCanvasRef.current || document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);

        const overlay = overlayRef.current;
        if (overlay) {
          overlay.width = w;
          overlay.height = h;
          const octx = overlay.getContext('2d');
          if (octx) {
            octx.clearRect(0, 0, w, h);
            octx.strokeStyle = '#F29B4A';
            octx.lineWidth = 3;
            octx.beginPath();
            octx.moveTo(lineConfig.p1.x * w, lineConfig.p1.y * h);
            octx.lineTo(lineConfig.p2.x * w, lineConfig.p2.y * h);
            octx.stroke();

            if (bodyTrackMode) {
              try {
                await preloadBodyModel();
                const persons = await detectBodyPersons(img.data, w, h);
                const tracks = trackerRef.current.update(persons);
                for (const tr of tracks) {
                  octx.strokeStyle = '#10B981';
                  octx.lineWidth = 2;
                  octx.strokeRect(tr.box.x1, tr.box.y1, tr.box.x2 - tr.box.x1, tr.box.y2 - tr.box.y1);
                  octx.fillStyle = '#14213D';
                  octx.fillRect(tr.box.x1, tr.box.y1 - 18, 64, 18);
                  octx.fillStyle = '#FFFDF8';
                  octx.font = '12px monospace';
                  octx.fillText(`ID:${tr.trackId}`, tr.box.x1 + 4, tr.box.y1 - 5);

                  const cross = detectLineCrossing(
                    lineConfig,
                    { x: tr.prevCenter.x / w, y: tr.prevCenter.y / h },
                    { x: tr.center.x / w, y: tr.center.y / h }
                  );
                  if (cross && debouncerRef.current.shouldEmit(`track-${tr.trackId}`, cross, Date.now())) {
                    await executeCrossingRecognition(img.data, w, h, cross, tr.trackId, tr.box);
                  }
                }
                return;
              } catch {
                // Fallback to direct face scan
              }
            }
          }
        }

        await executeCrossingRecognition(img.data, w, h, 'entry', 0, undefined, true);
      } finally {
        inFlightScanRef.current = false;
      }
    };
  });

  // Continuous scanning + optional ByteTrack virtual line crossing loop
  useEffect(() => {
    if (!autoScan || showRegister) return;
    const id = setInterval(() => {
      void autoTickRef.current?.();
    }, 1100);
    return () => clearInterval(id);
  }, [autoScan, showRegister]);

  async function handleManualScan(eventType: 'entry' | 'exit') {
    if (!videoRef.current || scanBusy) return;
    setScanBusy(true);
    try {
      const video = videoRef.current;
      const w = video.videoWidth || 640;
      const h = video.videoHeight || 480;
      const canvas = frameCanvasRef.current || document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      await executeCrossingRecognition(img.data, w, h, eventType, 1);
    } finally {
      setScanBusy(false);
    }
  }

  async function handleUploadScanFrame(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanBusy(true);
    try {
      const bmp = await createImageBitmap(file);
      const canvas = frameCanvasRef.current || document.createElement('canvas');
      canvas.width = Math.min(640, bmp.width);
      canvas.height = Math.round((bmp.height / bmp.width) * canvas.width);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close();
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      await executeCrossingRecognition(img.data, canvas.width, canvas.height, 'entry', 99);
    } finally {
      setScanBusy(false);
      e.target.value = '';
    }
  }

  async function handleOperatorFileDispute() {
    if (!lastOutcome?.student || !activeCamera) return;
    const currentSess = activeCamera.classroom_id
      ? sessions.find((s) => s.classroom_id === activeCamera.classroom_id)
      : null;
    const { error } = await supabase.from('access_disputes').insert({
      student_id: lastOutcome.student.id,
      class_session_id: currentSess?.id ?? null,
      camera_device_id: activeCamera.id,
      attempted_action: `${activeCamera.location_type}_${lastOutcome.event_type}`,
      system_denial_reason: lastOutcome.denial_reason,
      student_message: 'Gate Operator flagged student complaint on scene for human audit.',
    });
    if (error) {
      setPackInfo(`Could not file dispute: ${error.message}`);
    } else {
      setPackInfo(`Access dispute filed for ${lastOutcome.student.full_name}.`);
    }
  }

  async function handleIdCardScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIdCardBlob(file);
    setIdOcrStatus('Scanning ID card (BarcodeDetector + OCR)...');
    let worker: { recognize: (img: Blob) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> } | null = null;
    try {
      let detectedId = '';
      const win = window as unknown as { BarcodeDetector?: new () => { detect: (img: ImageBitmap) => Promise<Array<{ rawValue: string }>> } };
      if (win.BarcodeDetector) {
        const bmp = await createImageBitmap(file);
        try {
          const det = new win.BarcodeDetector();
          const codes = await det.detect(bmp);
          if (codes.length > 0 && /\d{5,}/.test(codes[0].rawValue)) {
            detectedId = codes[0].rawValue.trim();
            setRegIdNum((prev) => prev || detectedId);
          }
        } finally {
          bmp.close();
        }
      }

      const { createWorker } = await import('tesseract.js');
      worker = await createWorker('eng');
      const { data } = await worker.recognize(file);

      const idMatch = data.text.match(/\b(20\d{5,9}|\d{7,10})\b/);
      if (idMatch && !detectedId) {
        setRegIdNum((prev) => prev || idMatch[1]);
      }
      const lines = data.text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => /^[A-Za-z ]{6,45}$/.test(l) && !/badr|university|faculty|student|card/i.test(l));
      if (lines.length > 0) {
        setRegName((prev) => prev || lines[0]);
      }
      setIdOcrStatus('ID OCR completed — review fields below.');
    } catch {
      setIdOcrStatus('ID card photo attached — enter fields manually or via voice dictation.');
    } finally {
      if (worker) await worker.terminate().catch(() => undefined);
      e.target.value = '';
    }
  }

  function handleVoiceDictation() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        start: () => void;
        onerror?: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        start: () => void;
        onerror?: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setIdOcrStatus('Voice dictation unavailable on this browser.');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'ar-EG';
      setIdOcrStatus('Listening... speak student name & ID number...');
      rec.onresult = (event) => {
        const text = event.results[0]?.[0]?.transcript ?? '';
        const digits = text.replace(/\D+/g, '');
        if (digits.length >= 6) setRegIdNum(digits);
        const cleanedName = text.replace(/\d+/g, '').trim();
        if (cleanedName) setRegName(cleanedName);
        setIdOcrStatus(`Dictated: "${text}"`);
      };
      rec.onerror = () => {
        setIdOcrStatus('Microphone permission denied or speech timed out.');
      };
      rec.start();
    } catch {
      setIdOcrStatus('Could not start voice dictation.');
    }
  }

  async function handleSubmitProvisional() {
    if (!regIdNum.trim() || !regName.trim() || regPoses.length < 3) {
      setRegError('University ID #, full name, and 3 captured face angles are required.');
      return;
    }
    setScanBusy(true);
    setRegError(null);
    setRegBanner(null);
    try {
      const folderTs = Date.now();
      const sampleMeta = [];
      for (const s of regPoses) {
        const p = `${userId}/provisional-${regIdNum.trim()}-${folderTs}-${s.pose_label}.jpg`;
        const { error: upErr } = await supabase.storage
          .from('enrollment-images')
          .upload(p, s.blob, { contentType: 'image/jpeg', upsert: true });
        if (upErr) throw upErr;
        sampleMeta.push({
          pose_label: s.pose_label,
          private_storage_path: p,
          quality_score: s.quality_score,
          blur_score: s.blur_score,
          liveness_score: s.liveness_score,
        });
      }
      if (idCardBlob) {
        const idPath = `${userId}/provisional-${regIdNum.trim()}-${folderTs}-id_card.jpg`;
        const { error: idErr } = await supabase.storage
          .from('enrollment-images')
          .upload(idPath, idCardBlob, { contentType: 'image/jpeg', upsert: true });
        if (idErr) throw idErr;
        sampleMeta.push({
          pose_label: 'id_card',
          private_storage_path: idPath,
          quality_score: 100,
          blur_score: 100,
          liveness_score: 1.0,
        });
      }

      const { data, error } = await supabase.rpc('operator_provisional_register', {
        p_university_student_number: regIdNum.trim(),
        p_full_name: regName.trim(),
        p_email: regEmail.trim() || undefined,
        p_department: regDept,
        p_academic_year: regYear,
        p_model_version: VISION_CONFIG.modelVersion,
        p_id_card_ocr_payload: { source: idOcrStatus || 'manual_operator' },
        p_samples: sampleMeta,
        p_embeddings: regPoses.map((s) => ({
          pose_label: s.pose_label,
          vector: s.vector,
          is_representative: s.is_representative,
        })),
        p_course_ids: regCourses,
        p_provisional_hours: 24,
      });
      if (error) throw error;
      const centerPose = regPoses.find((p) => p.pose_label === 'center') ?? regPoses[0];
      setLastEnrolledVec(centerPose.vector);
      await handleSyncPack();
      const res = data as { provisional_until?: string };
      setRegBanner(
        `Provisional 24h entry granted until ${new Date(res.provisional_until || Date.now()).toLocaleString()}! Admin notified for tomorrow's final confirmation.`
      );
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Provisional registration failed.');
    } finally {
      setScanBusy(false);
    }
  }

  const activeSession = activeCamera?.classroom_id
    ? sessions.find((s) => s.classroom_id === activeCamera.classroom_id && (s.status === 'active' || s.status === 'scheduled'))
    : null;

  return (
    <div className="min-h-screen bg-[#F7F5EF]">
      <PortalNav
        userEmail={userEmail}
        userName={userName}
        role={role}
        queuedCount={queuedCount}
        onSyncNow={handleFlushOutbox}
      />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 md:px-6">
        {/* Top Mode & Vault Toolbar */}
        <section className="buc-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => switchLocationMode('gate')}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                locationFilter === 'gate' ? 'bg-[#14213D] text-white' : 'bg-[#EDE7DA] text-[#3E4A5C]'
              }`}
            >
              {t('gateMode')}
            </button>
            <button
              type="button"
              onClick={() => switchLocationMode('classroom')}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                locationFilter === 'classroom' ? 'bg-[#14213D] text-white' : 'bg-[#EDE7DA] text-[#3E4A5C]'
              }`}
            >
              {t('classroomMode')}
            </button>
            <select
              value={selectedCameraId}
              onChange={(e) => selectCameraById(e.target.value)}
              className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-xs font-semibold text-[#14213D]"
            >
              {filteredCameras.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.device_name} ({cam.classrooms?.room_number || cam.location_type})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSimulateOffline((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                simulateOffline
                  ? 'border-[#F29B4A] bg-[#FEF3C7] text-[#92400E]'
                  : 'border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
              }`}
            >
              <WifiOff className="h-3.5 w-3.5" />
              {simulateOffline ? 'Offline Sim: ON' : 'Offline Sim: OFF'}
            </button>

            <button
              type="button"
              onClick={handleSyncPack}
              className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
            >
              <DatabaseBackup className="h-3.5 w-3.5 text-[#B5570B]" />
              {packInfo}
            </button>

            <button
              type="button"
              onClick={() => setShowRegister((v) => !v)}
              className="buc-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {t('registerNewStudent')}
            </button>
          </div>
        </section>

        {activeSession && (
          <div className="rounded-2xl border border-[#D8D1C3] bg-[#FFFDF8] px-4 py-3 text-xs text-[#3E4A5C] flex flex-wrap items-center justify-between gap-2">
            <span>
              Active Hall Window: <strong className="text-[#14213D]">{activeSession.courses?.course_code}</strong> ({activeSession.section_label}) · Room{' '}
              <strong>{activeSession.classrooms?.room_number}</strong>
            </span>
            <span className="font-mono">
              Opens {activeSession.early_entry_minutes}m early · Grace {activeSession.late_grace_minutes}m · {activeSession.enrolled_seat_count}/{activeSession.max_capacity} seats
            </span>
          </div>
        )}

        {/* Prominent Gate Access Banner */}
        {lastOutcome && (
          <section
            data-testid="gate-outcome-banner"
            className={`rounded-2xl border-2 p-5 transition ${
              lastOutcome.access_granted
                ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]'
                : 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {lastOutcome.access_granted ? (
                  <CheckCircle2 className="mt-0.5 h-8 w-8 shrink-0" />
                ) : (
                  <AlertOctagon className="mt-0.5 h-8 w-8 shrink-0" />
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold tracking-tight">
                      {lastOutcome.access_granted ? 'ACCESS GRANTED' : 'ACCESS DENIED'}
                    </h2>
                    <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-xs font-semibold uppercase">
                      {lastOutcome.event_type} · {Math.round(lastOutcome.similarity * 100)}% match
                    </span>
                    {lastOutcome.offline && (
                      <StatusBadge tone="warning">OFFLINE VAULT</StatusBadge>
                    )}
                  </div>

                  {lastOutcome.student ? (
                    <div className="mt-1.5 text-sm font-medium">
                      <span>{lastOutcome.student.full_name}</span>
                      <span className="mx-2 font-mono text-xs">#{lastOutcome.student.university_student_number}</span>
                      <StatusBadge tone={toneForEnrollment(lastOutcome.student.enrollment_status)}>
                        {lastOutcome.student.enrollment_status}
                      </StatusBadge>
                      <StatusBadge tone={toneForWarning(lastOutcome.student.warning_level)} className="ml-1">
                        {lastOutcome.student.attendance_points} pts
                      </StatusBadge>
                    </div>
                  ) : null}

                  {lastOutcome.denial_reason && (
                    <p className="mt-2 rounded-xl bg-white/75 px-3 py-2 text-sm font-bold text-[#991B1B]">
                      {lastOutcome.denial_reason}
                    </p>
                  )}

                  {lastOutcome.attendance && (
                    <p className="mt-1.5 text-xs font-semibold">
                      Session Status: {lastOutcome.attendance.status.toUpperCase()}
                      {lastOutcome.attendance.minutes_late > 0
                        ? ` (+${lastOutcome.attendance.minutes_late} min, -${lastOutcome.attendance.points_deducted} pts)`
                        : ' (On Time / Grace Period, 0 deduction)'}
                    </p>
                  )}
                </div>
              </div>

              {!lastOutcome.access_granted && lastOutcome.student && (
                <button
                  type="button"
                  onClick={handleOperatorFileDispute}
                  className="rounded-xl border border-[#991B1B] bg-white px-3.5 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2]"
                >
                  {t('reportDispute')}
                </button>
              )}
            </div>
          </section>
        )}

        {/* Register New Student by University ID Card (Provisional 24h Pass) */}
        {showRegister ? (
          <section className="buc-card space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#14213D]">
                  Gate Provisional Registration (ID Card + Voice + 3 Face Poses)
                </h2>
                <p className="text-xs text-[#5E6878]">
                  Grants immediate 24-hour entry &amp; notifies Administration to confirm or reject before tomorrow.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegister(false)}
                className="buc-btn-secondary px-3 py-1.5 text-xs"
              >
                Close Registration
              </button>
            </div>

            {regError && (
              <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{regError}</span>
              </div>
            )}
            {regBanner && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs font-semibold text-[#065F46]">
                <span>{regBanner}</span>
                {lastEnrolledVec && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowRegister(false);
                      submitEmbeddingCrossing(lastEnrolledVec, 'center', 96, 'entry', 100);
                    }}
                    className="buc-btn-primary px-3 py-1.5 text-xs"
                  >
                    {t('testGateNow')}
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => idCardInputRef.current?.click()}
                className="buc-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs"
              >
                <ScanLine className="h-4 w-4 text-[#B5570B]" />
                {t('scanIdCard')}
              </button>
              <input
                ref={idCardInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleIdCardScan}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleVoiceDictation}
                className="buc-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs"
              >
                <Mic className="h-4 w-4 text-[#B5570B]" />
                {t('voiceDictate')}
              </button>
              {idOcrStatus && (
                <span className="self-center text-xs font-medium text-[#5E6878]">{idOcrStatus}</span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input
                required
                value={regIdNum}
                onChange={(e) => setRegIdNum(e.target.value)}
                placeholder="University Student ID #"
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm font-mono"
              />
              <input
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Student Full Name"
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
              />
              <input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="Email (optional)"
                className="rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <input
                  value={regDept}
                  onChange={(e) => setRegDept(e.target.value)}
                  placeholder="Department"
                  className="flex-1 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
                />
                <select
                  value={regYear}
                  onChange={(e) => setRegYear(Number(e.target.value))}
                  className="w-20 rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-2 py-2 text-sm"
                >
                  {[1, 2, 3, 4, 5].map((y) => (
                    <option key={y} value={y}>Y{y}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-[#14213D]">Assign Registered Courses (60-Seat Auto-Allocator):</p>
              <div className="flex flex-wrap gap-2">
                {courses.map((c) => {
                  const checked = regCourses.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                        checked
                          ? 'border-[#B5570B] bg-[#FFF3E6] text-[#994606] font-semibold'
                          : 'border-[#D8D1C3] bg-[#F7F5EF] text-[#3E4A5C]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setRegCourses((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                          )
                        }
                        className="accent-[#B5570B]"
                      />
                      {c.course_code}
                    </label>
                  );
                })}
              </div>
            </div>

            <FaceEnrollCamera
              requiredPoses={['center', 'left', 'right']}
              onComplete={setRegPoses}
            />

            <button
              type="button"
              disabled={scanBusy || regPoses.length < 3}
              onClick={handleSubmitProvisional}
              className="buc-btn-primary w-full py-3 text-sm"
            >
              {scanBusy ? 'Registering Student...' : t('submitProvisional')}
            </button>
          </section>
        ) : (
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Live Camera & Line Crossing Overlay */}
            <section className="buc-card space-y-4 p-5 lg:col-span-7">
              <div className="relative overflow-hidden rounded-2xl border border-[#D8D1C3] bg-[#14213D]">
                <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full object-cover" />
                <canvas
                  ref={overlayRef}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const yNorm = Math.max(0.15, Math.min(0.85, (e.clientY - rect.top) / rect.height));
                    setLineConfig((prev) => ({
                      ...prev,
                      p1: { x: 0.1, y: yNorm },
                      p2: { x: 0.9, y: yNorm },
                    }));
                  }}
                  className="absolute inset-0 h-full w-full cursor-crosshair"
                />
                <canvas ref={frameCanvasRef} className="hidden" />
                <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between rounded-lg bg-[#14213D]/80 px-3 py-1.5 text-xs text-[#FFFDF8]">
                  <span>{cameraStatus}</span>
                  <span className="font-mono">{bodyTrackMode ? 'YOLO11n + ByteTrack' : 'Face-Direct'}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={scanBusy}
                  onClick={() => handleManualScan('entry')}
                  className="buc-btn-primary inline-flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-xs"
                >
                  <Camera className="h-4 w-4" />
                  Scan Entry Now
                </button>
                <button
                  type="button"
                  disabled={scanBusy}
                  onClick={() => handleManualScan('exit')}
                  className="buc-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-xs"
                >
                  <RefreshCw className="h-4 w-4" />
                  Scan Exit Now
                </button>
                <button
                  type="button"
                  onClick={() => setAutoScan((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    autoScan ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]' : 'border-[#D8D1C3] bg-[#EDE7DA] text-[#14213D]'
                  }`}
                >
                  <Activity className="h-4 w-4" />
                  {autoScan ? 'Auto-Scan: ON' : 'Auto-Scan: OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setBodyTrackMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    bodyTrackMode ? 'border-[#B5570B] bg-[#FFF3E6] text-[#994606]' : 'border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
                  }`}
                >
                  Body Line Tracker (+10 MB)
                </button>
                <button
                  type="button"
                  onClick={() => frameInputRef.current?.click()}
                  className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-2.5 text-xs"
                >
                  <Upload className="h-4 w-4" />
                  Upload Test Frame
                </button>
                <input
                  ref={frameInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadScanFrame}
                  className="hidden"
                />
              </div>
              <p className="text-[11px] text-[#5E6878]">
                Tip: Click anywhere vertically on the video preview to move the virtual entry/exit crossing threshold line.
              </p>
            </section>

            {/* Recent Crossing Feed */}
            <section className="buc-card p-5 lg:col-span-5">
              <h2 className="text-sm font-bold text-[#14213D]">Recent Gate &amp; Door Activity</h2>
              <div className="mt-3 space-y-2.5">
                {recentFeed.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#5E6878]">
                    Waiting for first student detection...
                  </p>
                ) : (
                  recentFeed.map((item, idx) => (
                    <div
                      key={`${item.timestamp}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#14213D]">
                          {item.student ? item.student.full_name : 'Unknown Visitor'}
                        </p>
                        <p className="font-mono text-[11px] text-[#5E6878]">
                          {item.timestamp} · {item.event_type.toUpperCase()} · {Math.round(item.similarity * 100)}%
                          {item.offline ? ' · OFFLINE' : ''}
                        </p>
                        {item.denial_reason && (
                          <p className="mt-1 text-[11px] text-[#991B1B]">{item.denial_reason}</p>
                        )}
                      </div>
                      <StatusBadge tone={item.access_granted ? 'success' : 'danger'}>
                        {item.access_granted ? 'ALLOWED' : 'DENIED'}
                      </StatusBadge>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
