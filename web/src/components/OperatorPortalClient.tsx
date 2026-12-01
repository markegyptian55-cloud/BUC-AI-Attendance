'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertOctagon,
  ArrowUp,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  DatabaseBackup,
  ExternalLink,
  KeyRound,
  Mic,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Upload,
  UserPlus,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PortalFooter, PortalNav } from '@/components/PortalNav';
import { StatusBadge, toneForEnrollment, toneForWarning } from '@/components/StatusBadge';
import { CapturedPoseSample, FaceEnrollCamera } from '@/components/FaceEnrollCamera';
import { formatFacultyDurationTag, getFacultyYears, type FacultyCatalogEntry } from '@/lib/academic/catalog';
import { playGateChime } from '@/lib/audio/gateChime';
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
import { clearOperatorVault } from '@/lib/offline/cryptoStore';
import { useLang } from '@/components/LanguageProvider';
import {
  getAttendanceStatusLabel,
  getEnrollmentStatusLabel,
  getSystemReasonLabel,
  TranslationKey,
} from '@/lib/i18n';
import type { Database } from '@/types/supabase';

interface FaceOverlayStamp {
  kind: 'scanning' | 'accepted' | 'denied';
  cx: number;
  cy: number;
  label: string;
  stampSeq: number;
}

type TransferDisputeRow = Database['public']['Tables']['access_disputes']['Row'] & {
  students?: { full_name: string; university_student_number: string; faculty: string } | null;
};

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
  sessions,
  faculties = [],
  initialTransferRequests = [],
}: {
  userId: string;
  userEmail: string;
  userName: string;
  role: Database['public']['Enums']['user_role'];
  cameras: Array<Database['public']['Tables']['camera_devices']['Row'] & { classrooms?: { room_number: string } | null }>;
  sessions: Array<
    Database['public']['Tables']['class_sessions']['Row'] & {
      courses?: { course_code: string; course_name: string; course_name_ar?: string | null } | null;
      classrooms?: { room_number: string } | null;
    }
  >;
  faculties?: FacultyCatalogEntry[];
  initialTransferRequests?: TransferDisputeRow[];
}) {
  const supabase = createClient();
  const router = useRouter();
  const { lang, t } = useLang();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const outcomeRef = useRef<HTMLElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameInputRef = useRef<HTMLInputElement | null>(null);
  const idCardInputRef = useRef<HTMLInputElement | null>(null);
  const trackerRef = useRef(new ByteTracker({ minHits: 1, maxTimeLost: 12 }));
  const debouncerRef = useRef(new CrossingDebouncer(300_000));
  const inFlightScanRef = useRef(false);
  const faceOverlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stampSeqRef = useRef(0);
  const faceHoldRef = useRef<{ sig: string; firstSeenAt: number } | null>(null);
  const unknownCooldownRef = useRef(false);

  const [locationFilter, setLocationFilter] = useState<'gate' | 'classroom'>('gate');
  const filteredCameras = cameras.filter((c) => c.location_type === locationFilter);
  const [selectedCameraId, setSelectedCameraId] = useState<string>(
    () => cameras.find((c) => c.location_type === 'gate')?.id ?? cameras[0]?.id ?? ''
  );
  const activeCamera =
    filteredCameras.find((c) => c.id === selectedCameraId) ?? filteredCameras[0] ?? cameras[0] ?? null;

  const [autoScan, setAutoScan] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [faceOverlayStamp, setFaceOverlayStamp] = useState<FaceOverlayStamp | null>(null);
  const [liveWatchMsg, setLiveWatchMsg] = useState<string | null>(null);
  const [bodyTrackMode, setBodyTrackMode] = useState(false);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [camFacing, setCamFacing] = useState<'user' | 'environment'>('user');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [unflipCapture, setUnflipCapture] = useState(false);
  const [lineConfig, setLineConfig] = useState<VirtualLineConfig>({
    p1: { x: 0.1, y: 0.52 },
    p2: { x: 0.9, y: 0.52 },
    entryVector: { x: 0, y: 1 },
  });

  const [offlinePack, setOfflinePack] = useState<OperatorOfflinePack | null>(null);
  const [packCount, setPackCount] = useState<number | null>(null);
  const [packCustomMsg, setPackCustomMsg] = useState<string | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);
  const [scanBusy, setScanBusy] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ScanOutcome | null>(null);
  const [recentFeed, setRecentFeed] = useState<ScanOutcome[]>([]);
  const [cameraStatusKey, setCameraStatusKey] = useState<TranslationKey>('opCamInit');
  const [showUnknownModal, setShowUnknownModal] = useState(false);
  const [transferRequests, setTransferRequests] = useState<TransferDisputeRow[]>(initialTransferRequests);
  const [transferBusyId, setTransferBusyId] = useState<string | null>(null);

  // Provisional ID-card registration drawer state (Faculty + Standing only at gate!)
  const defaultRegFaculty = faculties.find((f) => f.code === 'BUS') ?? faculties[0] ?? null;
  const [showRegister, setShowRegister] = useState(false);
  const [showRegModal, setShowRegModal] = useState(false);
  const [regIdNum, setRegIdNum] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regFacultyId, setRegFacultyId] = useState<string>(defaultRegFaculty?.id ?? '');
  const selectedRegFaculty = faculties.find((f) => f.id === regFacultyId) ?? defaultRegFaculty;
  const regYearOptions = getFacultyYears(selectedRegFaculty);
  const [regYear, setRegYear] = useState(1);
  const boundedRegYear = Math.min(regYear, selectedRegFaculty?.duration_years ?? 7);
  const [regPoses, setRegPoses] = useState<CapturedPoseSample[]>([]);
  const [idOcrStatus, setIdOcrStatus] = useState<string | null>(null);
  const [idCardBlob, setIdCardBlob] = useState<Blob | null>(null);
  const [lastEnrolledVec, setLastEnrolledVec] = useState<number[] | null>(null);
  const [provisionedCreds, setProvisionedCreds] = useState<{
    email: string;
    password: string | null;
    created: boolean;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [regBanner, setRegBanner] = useState<string | null>(null);
  const [regError, setRegError] = useState<string | null>(null);

  const handleSyncPack = useCallback(async () => {
    try {
      const { pack } = await syncOfflinePack(supabase, VISION_CONFIG.modelVersion);
      setOfflinePack(pack);
      setPackCount(pack.students.length);
      setPackCustomMsg(null);
    } catch (err) {
      setPackCustomMsg(err instanceof Error ? err.message : t('authErrGeneric'));
    }
  }, [supabase, t]);

  const handleFlushOutbox = useCallback(async () => {
    const res = await flushOfflineOutbox(supabase);
    const remaining = await countOfflineOutbox();
    setQueuedCount(remaining);
    if (res.synced > 0 && res.failed === 0) {
      setPackCustomMsg(`${t('opSyncedPrefix')} ${res.synced}`);
    } else if (res.failed > 0) {
      setPackCustomMsg(`${t('opSyncedPrefix')} ${res.synced} (${res.lastError || ''})`);
    }
  }, [supabase, t]);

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
        setPackCount(p.students.length);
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

  const showFaceStamp = useCallback((stamp: Omit<FaceOverlayStamp, 'stampSeq'>, durationMs: number) => {
    if (faceOverlayTimerRef.current) {
      clearTimeout(faceOverlayTimerRef.current);
      faceOverlayTimerRef.current = null;
    }
    const stampSeq = stampSeqRef.current + 1;
    stampSeqRef.current = stampSeq;
    setFaceOverlayStamp({ ...stamp, stampSeq });
    faceOverlayTimerRef.current = setTimeout(() => {
      setFaceOverlayStamp((prev) => (prev && prev.stampSeq === stampSeq ? null : prev));
    }, durationMs);
  }, []);

  function handlePickCameraLocation(cam: typeof cameras[number]) {
    setLocationFilter(cam.location_type as 'gate' | 'classroom');
    selectCameraById(cam.id);
    debouncerRef.current.reset();
    faceHoldRef.current = null;
    setFaceOverlayStamp(null);
    setLastOutcome(null);
    setShowUnknownModal(false);
    setLiveWatchMsg(null);
    setAutoScan(true);
  }

  function drawScannerVideoFrame(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    shouldUnflip: boolean
  ): { data: Uint8ClampedArray; width: number; height: number } | null {
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (shouldUnflip) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();
    const img = ctx.getImageData(0, 0, width, height);
    return { data: img.data, width, height };
  }

  const finalizeOutcomeFeedback = useCallback(
    (out: ScanOutcome, faceCenterNorm: { cx: number; cy: number }, fromAutoScan: boolean) => {
      setLastOutcome(out);
      setRecentFeed((prev) => [out, ...prev.slice(0, 14)]);

      if (out.access_granted) {
        if (soundEnabled) playGateChime('accepted');
        showFaceStamp(
          {
            kind: 'accepted',
            cx: faceCenterNorm.cx,
            cy: faceCenterNorm.cy,
            label: out.student ? out.student.full_name : t('opFaceStampVerified'),
          },
          2100
        );
        setShowUnknownModal(false);
        return;
      }

      if (soundEnabled) playGateChime('denied');
      showFaceStamp(
        {
          kind: 'denied',
          cx: faceCenterNorm.cx,
          cy: faceCenterNorm.cy,
          label: out.student ? out.student.full_name : t('opFaceStampDenied'),
        },
        1250
      );

      if (out.recognition_status === 'unknown' || out.denial_reason?.startsWith('UNRECOGNIZED_FACE:')) {
        if (!fromAutoScan || !unknownCooldownRef.current) {
          unknownCooldownRef.current = true;
          setShowUnknownModal(true);
          setTimeout(() => {
            unknownCooldownRef.current = false;
          }, 6000);
        }
        if (!fromAutoScan) {
          setAutoScan(false);
        }
      }
    },
    [showFaceStamp, soundEnabled, t]
  );

  useEffect(() => {
    if (showRegister) {
      if (videoRef.current?.srcObject) {
        (videoRef.current.srcObject as MediaStream).getTracks().forEach((tr) => tr.stop());
        videoRef.current.srcObject = null;
      }
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    async function openScannerCam() {
      try {
        const videoConstraint: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { facingMode: camFacing, width: { ideal: 640 }, height: { ideal: 480 } };
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        if (navigator.mediaDevices.enumerateDevices) {
          const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          if (!cancelled) {
            setVideoDevices(devs.filter((d) => d.kind === 'videoinput'));
          }
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
          setCameraStatusKey('opCamReady');
        }
      } catch {
        setCameraStatusKey('opCamUnavailable');
      }
    }
    void openScannerCam();
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((tr) => tr.stop());
    };
  }, [camFacing, selectedDeviceId, showRegister]);

  async function submitEmbeddingCrossing(
    embeddingVec: number[],
    poseHint: string,
    qualityScore: number,
    eventType: 'entry' | 'exit',
    trackId = 0,
    overrideCameraId?: string,
    faceCenterNorm: { cx: number; cy: number } = { cx: 0.5, cy: 0.45 },
    fromAutoScan = false
  ) {
    const targetCamera =
      (overrideCameraId ? cameras.find((c) => c.id === overrideCameraId) : null) ?? activeCamera;
    if (!targetCamera) return;
    const isOffline = simulateOffline || !navigator.onLine;
    const nowIso = new Date().toISOString();
    const idempotencyKey = crypto.randomUUID();

    if (!isOffline) {
      try {
        const { data, error } = await supabase.rpc('match_and_record_crossing', {
          p_camera_device_id: targetCamera.id,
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
          finalizeOutcomeFeedback(out, faceCenterNorm, fromAutoScan);
          return;
        }
      } catch {
        // Fall through cleanly to offline vault matcher
      }
    }

    const pack = offlinePack ?? (await loadOfflinePack());
    if (!pack) {
      if (soundEnabled) playGateChime('denied');
      showFaceStamp(
        { kind: 'denied', cx: faceCenterNorm.cx, cy: faceCenterNorm.cy, label: t('opFaceStampDenied') },
        1250
      );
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
      cameraId: targetCamera.id,
      queryEmbedding: embeddingVec,
      poseHint,
      eventType,
    });

    await queueOfflineCrossing({
      idempotency_key: idempotencyKey,
      camera_device_id: targetCamera.id,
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
    finalizeOutcomeFeedback(out, faceCenterNorm, fromAutoScan);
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
      faceHoldRef.current = null;
      if (enforceLocalDebounce) {
        setLiveWatchMsg(t('opAutoWatchIdle'));
        return;
      }
      if (soundEnabled) playGateChime('denied');
      showFaceStamp({ kind: 'denied', cx: 0.5, cy: 0.45, label: t('opFaceStampDenied') }, 1250);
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

    setLiveWatchMsg(null);
    const best = faces[0];
    const rawCx = (best.face.box.x1 + best.face.box.x2) / (2 * Math.max(1, width));
    const rawCy = (best.face.box.y1 + best.face.box.y2) / (2 * Math.max(1, height));
    const screenCx = Math.max(0.16, Math.min(0.84, mirrorPreview !== unflipCapture ? 1 - rawCx : rawCx));
    const screenCy = Math.max(0.2, Math.min(0.76, rawCy));
    const faceCenterNorm = { cx: screenCx, cy: screenCy };

    if (enforceLocalDebounce) {
      const sig = `${activeCamera.id}:${Math.round(best.embedding[0] * 10)}_${Math.round(best.embedding[1] * 10)}`;
      const now = Date.now();
      if (!faceHoldRef.current || faceHoldRef.current.sig !== sig) {
        faceHoldRef.current = { sig, firstSeenAt: now };
        showFaceStamp({ kind: 'scanning', cx: screenCx, cy: screenCy, label: t('opLiveScanningFace') }, 1600);
        return;
      }
      if (now - faceHoldRef.current.firstSeenAt < 850) {
        showFaceStamp({ kind: 'scanning', cx: screenCx, cy: screenCy, label: t('opLiveScanningFace') }, 1600);
        return;
      }

      const quickKey = `${activeCamera.id}:${Math.round(best.embedding[0] * 100)}_${Math.round(best.embedding[1] * 100)}_${Math.round(best.embedding[2] * 100)}`;
      if (!debouncerRef.current.shouldEmit(quickKey, eventType, now)) {
        return;
      }
      // Re-arm after cooldown cleanly; short 4s cooldown if previously unknown so next attempt still flashes cleanly
      faceHoldRef.current = null;
    }

    await submitEmbeddingCrossing(
      Array.from(best.embedding),
      best.quality.pose,
      best.quality.qualityScore,
      eventType,
      trackId,
      undefined,
      faceCenterNorm,
      enforceLocalDebounce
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
        const canvas = frameCanvasRef.current || document.createElement('canvas');
        const img = drawScannerVideoFrame(video, canvas, unflipCapture);
        if (!img) return;
        const { width: w, height: h, data } = img;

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
                const persons = await detectBodyPersons(data, w, h);
                const tracks = trackerRef.current.update(persons);
                for (const tr of tracks) {
                  const drawX = mirrorPreview && !unflipCapture ? w - tr.box.x2 : tr.box.x1;
                  const boxW = tr.box.x2 - tr.box.x1;
                  octx.strokeStyle = '#10B981';
                  octx.lineWidth = 2;
                  octx.strokeRect(drawX, tr.box.y1, boxW, tr.box.y2 - tr.box.y1);
                  octx.fillStyle = '#14213D';
                  octx.fillRect(drawX, tr.box.y1 - 18, 64, 18);
                  octx.fillStyle = '#FFFDF8';
                  octx.font = '12px monospace';
                  octx.fillText(`ID:${tr.trackId}`, drawX + 4, tr.box.y1 - 5);

                  const cross = detectLineCrossing(
                    lineConfig,
                    { x: tr.prevCenter.x / w, y: tr.prevCenter.y / h },
                    { x: tr.center.x / w, y: tr.center.y / h }
                  );
                  if (cross && debouncerRef.current.shouldEmit(`track-${tr.trackId}`, cross, Date.now())) {
                    await executeCrossingRecognition(data, w, h, cross, tr.trackId, tr.box);
                  }
                }
                return;
              } catch {
                // Fallback to direct face scan
              }
            }
          }
        }

        await executeCrossingRecognition(data, w, h, 'entry', 0, undefined, true);
      } finally {
        inFlightScanRef.current = false;
      }
    };
  });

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
      const canvas = frameCanvasRef.current || document.createElement('canvas');
      const img = drawScannerVideoFrame(videoRef.current, canvas, unflipCapture);
      if (!img) return;
      await executeCrossingRecognition(img.data, img.width, img.height, eventType, 1);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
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
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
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
      setPackCustomMsg(error.message);
    } else {
      setPackCustomMsg(
        lang === 'ar'
          ? `تم فتح طلب مراجعة للطالب: ${lastOutcome.student.full_name}`
          : `Access dispute filed for ${lastOutcome.student.full_name}.`
      );
    }
  }

  async function handleIdCardScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIdCardBlob(file);
    setIdOcrStatus(
      lang === 'ar' ? 'جاري قراءة الكارنيه بالذكاء الضوئي...' : 'Scanning ID card (BarcodeDetector + OCR)...'
    );
    let worker: { recognize: (img: Blob) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> } | null = null;
    try {
      let detectedId = '';
      const win = window as unknown as {
        BarcodeDetector?: new () => { detect: (img: ImageBitmap) => Promise<Array<{ rawValue: string }>> };
      };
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
      setIdOcrStatus(lang === 'ar' ? 'تم مسح الكارنيه — راجع الحقول بالأسفل.' : 'ID OCR completed — review fields below.');
    } catch {
      setIdOcrStatus(
        lang === 'ar'
          ? 'تم إرفاق صورة الكارنيه — أدخل البيانات يدويًا أو بالإملاء الصوتي.'
          : 'ID card photo attached — enter fields manually or via voice dictation.'
      );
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
      setIdOcrStatus(
        lang === 'ar' ? 'الإملاء الصوتي غير مدعوم على هذا المتصفح.' : 'Voice dictation unavailable on this browser.'
      );
      return;
    }
    try {
      const rec = new SR();
      rec.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
      setIdOcrStatus(
        lang === 'ar' ? 'جاري الاستماع... انطق اسم الطالب والرقم الجامعي...' : 'Listening... speak student name & ID number...'
      );
      rec.onresult = (event) => {
        const text = event.results[0]?.[0]?.transcript ?? '';
        const digits = text.replace(/\D+/g, '');
        if (digits.length >= 6) setRegIdNum(digits);
        const cleanedName = text.replace(/\d+/g, '').trim();
        if (cleanedName) setRegName(cleanedName);
        setIdOcrStatus(`${lang === 'ar' ? 'تم التقاط:' : 'Dictated:'} "${text}"`);
      };
      rec.onerror = () => {
        setIdOcrStatus(
          lang === 'ar' ? 'تم رفض إذن الميكروفون أو انتهت المهلة.' : 'Microphone permission denied or speech timed out.'
        );
      };
      rec.start();
    } catch {
      setIdOcrStatus(lang === 'ar' ? 'تعذر بدء الإملاء الصوتي.' : 'Could not start voice dictation.');
    }
  }

  async function handleSubmitProvisional() {
    if (!regIdNum.trim() || !regName.trim() || regPoses.length < 3) {
      setRegError(
        lang === 'ar'
          ? 'الرقم الجامعي والاسم الكامل و3 زوايا للوجه مطلوبة للإرسال.'
          : 'University ID #, full name, and 3 captured face angles are required.'
      );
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
        p_faculty_id: selectedRegFaculty?.id,
        p_faculty: selectedRegFaculty?.name_en,
        p_department: selectedRegFaculty?.name_en,
        p_academic_year: boundedRegYear,
        p_model_version: VISION_CONFIG.modelVersion,
        p_id_card_ocr_payload: { source: idOcrStatus || 'manual_operator' },
        p_samples: sampleMeta,
        p_embeddings: regPoses.map((s) => ({
          pose_label: s.pose_label,
          vector: s.vector,
          is_representative: s.is_representative,
        })),
        p_course_ids: [],
        p_provisional_hours: 24,
      });
      if (error) throw error;
      const centerPose = regPoses.find((p) => p.pose_label === 'center') ?? regPoses[0];
      setLastEnrolledVec(centerPose.vector);
      await handleSyncPack();
      const res = data as {
        provisional_until?: string;
        credentials_created?: boolean;
        provisioned_email?: string;
        provisioned_password?: string | null;
      };
      if (res.provisioned_email) {
        setProvisionedCreds({
          email: res.provisioned_email,
          password: res.provisioned_password ?? null,
          created: Boolean(res.credentials_created),
        });
        setCopiedCreds(false);
      }
      setRegBanner(
        lang === 'ar'
          ? `تم منح دخول مؤقت 24 ساعة حتى ${new Date(res.provisional_until || Date.now()).toLocaleString()} وإشعار الإدارة لتأكيد الغد.`
          : `Provisional 24h entry granted until ${new Date(res.provisional_until || Date.now()).toLocaleString()}! Admin notified for tomorrow's final confirmation.`
      );
      setShowRegModal(true);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setScanBusy(false);
    }
  }

  function handleTestGateEntryNow() {
    const gateCam = cameras.find((c) => c.location_type === 'gate') ?? cameras[0] ?? null;
    setLocationFilter('gate');
    if (gateCam) selectCameraById(gateCam.id);
    debouncerRef.current.reset();
    setShowRegModal(false);
    setShowRegister(false);
    setShowUnknownModal(false);
    setLiveWatchMsg(null);
    setAutoScan(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (lastEnrolledVec && gateCam) {
      void submitEmbeddingCrossing(lastEnrolledVec, 'center', 96, 'entry', 100, gateCam.id);
    }
  }

  async function handleApproveFacultyTransfer(req: TransferDisputeRow) {
    const ev = (req.evidence ?? {}) as Record<string, unknown>;
    const targetFacultyId = typeof ev.target_faculty_id === 'string' ? ev.target_faculty_id : '';
    if (!targetFacultyId || !req.student_id) return;
    setTransferBusyId(req.id);
    try {
      const { error } = await supabase.rpc('staff_transfer_student_faculty', {
        p_student_id: req.student_id,
        p_target_faculty_id: targetFacultyId,
        p_dispute_id: req.id,
        p_notes: `Approved by Operations (${userName})`,
      });
      if (error) throw error;
      setTransferRequests((prev) => prev.filter((item) => item.id !== req.id));
      setPackCustomMsg(t('opApproveTransferBtn'));
    } catch (err) {
      setPackCustomMsg(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setTransferBusyId(null);
    }
  }

  async function handleDeclineFacultyTransfer(reqId: string) {
    setTransferBusyId(reqId);
    try {
      const { error } = await supabase.rpc('review_access_dispute', {
        p_dispute_id: reqId,
        p_resolution: 'confirmed_system_correct',
        p_reviewer_notes: `Declined by Operations (${userName})`,
        p_excuse_session: false,
      });
      if (error) throw error;
      setTransferRequests((prev) => prev.filter((item) => item.id !== reqId));
    } catch (err) {
      setPackCustomMsg(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setTransferBusyId(null);
    }
  }

  async function handleGoToStudentLogin() {
    if (!provisionedCreds) return;
    const text = provisionedCreds.password
      ? `Email: ${provisionedCreds.email}\nPassword: ${provisionedCreds.password}`
      : `Email: ${provisionedCreds.email}`;
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedCreds(true);
    await clearOperatorVault().catch(() => undefined);
    await supabase.auth.signOut().catch(() => undefined);
    router.push(`/login?role=student&email=${encodeURIComponent(provisionedCreds.email)}`);
    router.refresh();
  }

  const activeSession = activeCamera?.classroom_id
    ? sessions.find((s) => s.classroom_id === activeCamera.classroom_id && (s.status === 'active' || s.status === 'scheduled'))
    : null;

  const packLabel =
    packCustomMsg ??
    (packCount !== null
      ? `${t('opPackLoadedPrefix')} ${packCount} ${t('opPackStudentsSuffix')}`
      : t('opPackNotCached'));

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F5EF]">
      <PortalNav
        userEmail={userEmail}
        userName={userName}
        role={role}
        queuedCount={queuedCount}
        onSyncNow={handleFlushOutbox}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        {/* Top Mode & Vault Toolbar */}
        <section className="buc-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#5E6878]">{t('opChooseLocationLabel')}</span>
            {cameras.map((cam) => {
              const isSelected = activeCamera?.id === cam.id;
              return (
                <button
                  key={cam.id}
                  type="button"
                  data-testid={`cam-location-${cam.id}`}
                  onClick={() => handlePickCameraLocation(cam)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    isSelected
                      ? 'border-[#B5570B] bg-[#14213D] text-white shadow-xs'
                      : 'border-[#D8D1C3] bg-[#EDE7DA] text-[#3E4A5C] hover:border-[#B5570B]'
                  }`}
                >
                  {cam.location_type === 'gate'
                    ? t('gateMode')
                    : `${cam.device_name} (${cam.classrooms?.room_number || cam.location_type})`}
                </button>
              );
            })}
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
              {simulateOffline ? t('opOfflineSimOn') : t('opOfflineSimOff')}
            </button>

            <button
              type="button"
              onClick={handleSyncPack}
              className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
            >
              <DatabaseBackup className="h-3.5 w-3.5 text-[#B5570B]" />
              {packLabel}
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

        {activeSession ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D8D1C3] bg-[#FFFDF8] px-4 py-3 text-xs text-[#3E4A5C]">
            <div className="space-y-0.5">
              <p>
                {t('opRoomActiveLecture')}{' '}
                <strong className="text-[#14213D]" dir="ltr">
                  {activeSession.courses?.course_code}
                </strong>{' '}
                —{' '}
                <span className="font-semibold text-[#14213D]">
                  {lang === 'ar'
                    ? activeSession.courses?.course_name_ar || activeSession.courses?.course_name
                    : activeSession.courses?.course_name}
                </span>{' '}
                ({activeSession.section_label}) · {t('stuRoomPrefix')}{' '}
                <strong dir="ltr">{activeSession.classrooms?.room_number}</strong>
              </p>
              <p className="text-[11px] text-[#5E6878]">
                {t('opRoomDoctor')}{' '}
                <strong className="text-[#14213D]">
                  {lang === 'ar'
                    ? activeSession.lecturer_display_name_ar || activeSession.lecturer_display_name
                    : activeSession.lecturer_display_name}
                </strong>{' '}
                ·{' '}
                {lang === 'ar' ? activeSession.schedule_days_ar : activeSession.schedule_days_en}
              </p>
            </div>
            <span className="font-mono">
              {t('opOpensPrefix')} {activeSession.early_entry_minutes} {t('opEarlySuffix')} · {t('opGracePrefix')}{' '}
              {activeSession.late_grace_minutes}m · {t('opRoomSeats')}{' '}
              {activeSession.enrolled_seat_count}/{activeSession.max_capacity}
            </span>
          </div>
        ) : locationFilter === 'gate' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DFD3] bg-[#FFFDF8] px-4 py-2.5 text-xs text-[#5E6878]">
            <span>{t('opGateScopeDesc')}</span>
            {activeCamera && (
              <span className="font-semibold text-[#065F46]">
                {t('opActiveScannerPrefix')} {activeCamera.device_name}
              </span>
            )}
          </div>
        ) : null}

        {transferRequests.length > 0 && (
          <section
            data-testid="op-transfer-queue"
            className="buc-card space-y-2.5 border-[#F29B4A]/60 bg-[#FFFDF8] p-4"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#994606]">
              <Building2 className="h-4 w-4 text-[#B5570B]" />
              <span>
                {t('opTransferReqQueueTitle')} ({transferRequests.length})
              </span>
            </div>
            <div className="space-y-2">
              {transferRequests.map((req) => {
                const ev = (req.evidence ?? {}) as Record<string, unknown>;
                const targetName =
                  lang === 'ar'
                    ? String(ev.target_faculty_name_ar || ev.target_faculty_name_en || '')
                    : String(ev.target_faculty_name_en || '');
                return (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#14213D]">
                        {req.students?.full_name}{' '}
                        <span className="font-mono text-[11px] text-[#5E6878]" dir="ltr">
                          #{req.students?.university_student_number}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5E6878]">
                        {req.students?.faculty || '—'} → <strong className="text-[#B5570B]">{targetName}</strong> ·{' '}
                        {req.student_message}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={transferBusyId === req.id}
                        onClick={() => handleApproveFacultyTransfer(req)}
                        className="buc-btn-primary px-3 py-1.5 text-xs"
                      >
                        {t('opApproveTransferBtn')}
                      </button>
                      <button
                        type="button"
                        disabled={transferBusyId === req.id}
                        onClick={() => handleDeclineFacultyTransfer(req.id)}
                        className="buc-btn-secondary px-3 py-1.5 text-xs"
                      >
                        {t('opRejectTransferBtn')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {showRegModal && provisionedCreds && (
          <div
            data-testid="registration-success-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/75 p-4 backdrop-blur-xs"
          >
            <div className="buc-card relative w-full max-w-lg space-y-4 border-2 border-[#065F46] p-5 shadow-2xl sm:p-6">
              <button
                type="button"
                onClick={() => setShowRegModal(false)}
                aria-label={t('opUnknownDismiss')}
                className="absolute top-4 end-4 rounded-lg p-1.5 text-[#5E6878] hover:bg-[#EDE7DA]"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-[#065F46]" />
                <div>
                  <h2 className="text-base font-bold text-[#065F46] sm:text-lg">{t('opRegModalTitle')}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#3E4A5C]">{t('opRegModalSubtitle')}</p>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-[#6EE7B7] bg-[#ECFDF5] p-3.5 text-xs" dir="ltr">
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-[#5E6878]">
                    {t('opCredEmailLabel')}
                  </span>
                  <span className="font-mono text-sm font-bold text-[#14213D] select-all">
                    {provisionedCreds.email}
                  </span>
                </div>
                {provisionedCreds.password && (
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-[#5E6878]">
                      {t('opCredPassLabel')}
                    </span>
                    <span className="font-mono text-sm font-bold text-[#14213D] select-all">
                      {provisionedCreds.password}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const text = provisionedCreds.password
                      ? `Email: ${provisionedCreds.email}\nPassword: ${provisionedCreds.password}`
                      : `Email: ${provisionedCreds.email}`;
                    void navigator.clipboard?.writeText(text);
                    setCopiedCreds(true);
                  }}
                  className="buc-btn-secondary mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedCreds ? t('opCredCopied') : t('opCredCopyBtn')}
                </button>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={handleTestGateEntryNow}
                  className="buc-btn-primary inline-flex flex-1 items-center justify-center gap-2 px-4 py-3 text-xs font-bold"
                >
                  <ArrowUp className="h-4 w-4" />
                  {t('opCredTestGateBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleGoToStudentLogin()}
                  className="buc-btn-secondary inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold"
                >
                  <ExternalLink className="h-4 w-4" />
                  {t('opRegModalGoStudentBtn')}
                </button>
              </div>
            </div>
          </div>
        )}

        {showUnknownModal && !showRegister && (
          <section
            data-testid="unknown-face-modal"
            className="rounded-2xl border-2 border-[#B5570B] bg-[#FFF3E6] p-5 shadow-md"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-2xl space-y-1">
                <h2 className="text-base font-bold text-[#994606]">{t('opUnknownTitle')}</h2>
                <p className="text-xs leading-relaxed text-[#7C3A06]">{t('opUnknownBody')}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowUnknownModal(false);
                    setRegBanner(null);
                    setRegError(null);
                    setProvisionedCreds(null);
                    setRegPoses([]);
                    setShowRegister(true);
                  }}
                  className="buc-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-xs"
                >
                  <UserPlus className="h-4 w-4" />
                  {t('opUnknownStartReg')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowUnknownModal(false);
                    debouncerRef.current.reset();
                    setAutoScan(true);
                  }}
                  className="buc-btn-secondary px-3.5 py-2.5 text-xs"
                >
                  {t('opUnknownDismiss')}
                </button>
              </div>
            </div>
          </section>
        )}

        {lastOutcome && (
          <section
            ref={outcomeRef}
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
                      {lastOutcome.access_granted ? t('opAccessGranted') : t('opAccessDenied')}
                    </h2>
                    <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-xs font-semibold">
                      {lastOutcome.event_type === 'exit'
                        ? lang === 'ar'
                          ? 'خروج'
                          : 'EXIT'
                        : lang === 'ar'
                        ? 'دخول'
                        : 'ENTRY'}{' '}
                      · {Math.round(lastOutcome.similarity * 100)}% {t('opMatchSuffix')}
                    </span>
                    {lastOutcome.offline && <StatusBadge tone="warning">{t('opOfflineVaultTag')}</StatusBadge>}
                  </div>

                  {lastOutcome.student ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm font-medium">
                      <span>{lastOutcome.student.full_name}</span>
                      <span className="mx-1 font-mono text-xs" dir="ltr">
                        #{lastOutcome.student.university_student_number}
                      </span>
                      <StatusBadge tone={toneForEnrollment(lastOutcome.student.enrollment_status)}>
                        {getEnrollmentStatusLabel(lastOutcome.student.enrollment_status, lang)}
                      </StatusBadge>
                      <StatusBadge tone={toneForWarning(lastOutcome.student.warning_level)} className="ms-1">
                        {lastOutcome.student.attendance_points} {t('stuPtsWord')}
                      </StatusBadge>
                    </div>
                  ) : null}

                  {lastOutcome.denial_reason && (
                    <p className="mt-2 rounded-xl bg-white/75 px-3 py-2 text-sm font-bold text-[#991B1B]">
                      {getSystemReasonLabel(lastOutcome.denial_reason, lang)}
                    </p>
                  )}

                  {lastOutcome.attendance && (
                    <p className="mt-1.5 text-xs font-semibold">
                      {t('opSessionStatusPrefix')} {getAttendanceStatusLabel(lastOutcome.attendance.status, lang)}
                      {lastOutcome.attendance.minutes_late > 0
                        ? ` (+${lastOutcome.attendance.minutes_late}m, -${lastOutcome.attendance.points_deducted} ${t('stuPtsWord')})`
                        : ` (${t('opOnTimeGrace')})`}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {!autoScan && !showRegister && (
                  <button
                    type="button"
                    onClick={() => {
                      debouncerRef.current.reset();
                      setLiveWatchMsg(null);
                      setAutoScan(true);
                    }}
                    className="buc-btn-secondary px-3.5 py-2 text-xs"
                  >
                    {t('opAutoDetectResume')}
                  </button>
                )}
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
            </div>
          </section>
        )}

        {showRegister ? (
          <section className="buc-card space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#14213D]">{t('opRegTitle')}</h2>
                <p className="text-xs text-[#5E6878]">{t('opRegDesc')}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegister(false)}
                className="buc-btn-secondary px-3 py-1.5 text-xs"
              >
                {t('opCloseReg')}
              </button>
            </div>

            {regError && (
              <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{regError}</span>
              </div>
            )}
            {regBanner && (
              <div className="space-y-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-xs text-[#065F46]">
                <div className="flex flex-wrap items-center justify-between gap-3 font-semibold">
                  <span>{regBanner}</span>
                  {lastEnrolledVec && (
                    <button
                      type="button"
                      onClick={handleTestGateEntryNow}
                      className="buc-btn-primary px-3.5 py-2 text-xs"
                    >
                      {t('opCredTestGateBtn')}
                    </button>
                  )}
                </div>

                {provisionedCreds && (
                  <div className="rounded-xl border border-[#6EE7B7] bg-white p-3.5 text-[#14213D]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-[#065F46]">
                        <KeyRound className="h-4 w-4" />
                        <span>{t('opCredCardTitle')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const text = provisionedCreds.password
                            ? `Email: ${provisionedCreds.email}\nPassword: ${provisionedCreds.password}`
                            : `Email: ${provisionedCreds.email}`;
                          void navigator.clipboard?.writeText(text);
                          setCopiedCreds(true);
                        }}
                        className="buc-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedCreds ? t('opCredCopied') : t('opCredCopyBtn')}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-[#5E6878]">{t('opCredCardSubtitle')}</p>
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-2" dir="ltr">
                      <div className="rounded-lg bg-[#F7F5EF] px-3 py-2">
                        <span className="block text-[10px] font-semibold uppercase text-[#5E6878]">
                          {t('opCredEmailLabel')}
                        </span>
                        <span className="font-mono text-xs font-bold">{provisionedCreds.email}</span>
                      </div>
                      {provisionedCreds.password && (
                        <div className="rounded-lg bg-[#F7F5EF] px-3 py-2">
                          <span className="block text-[10px] font-semibold uppercase text-[#5E6878]">
                            {t('opCredPassLabel')}
                          </span>
                          <span className="font-mono text-xs font-bold">{provisionedCreds.password}</span>
                        </div>
                      )}
                    </div>
                  </div>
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
              {idOcrStatus && <span className="self-center text-xs font-medium text-[#5E6878]">{idOcrStatus}</span>}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <input
                required
                dir="ltr"
                value={regIdNum}
                onChange={(e) => setRegIdNum(e.target.value)}
                placeholder={t('opRegIdPh')}
                className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 font-mono text-sm"
              />
              <input
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder={t('opRegNamePh')}
                className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
              />
              <input
                type="email"
                dir="ltr"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder={t('opRegEmailPh')}
                className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm"
              />
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-[#5E6878]">
                  {t('opRegSelectFaculty')}
                </label>
                <select
                  data-testid="op-reg-faculty-select"
                  value={selectedRegFaculty?.id ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setRegFacultyId(nextId);
                    const nextFac = faculties.find((f) => f.id === nextId);
                    if (nextFac && regYear > nextFac.duration_years) {
                      setRegYear(1);
                    }
                  }}
                  className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm font-semibold text-[#14213D]"
                >
                  {faculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {lang === 'ar' ? f.name_ar : f.name_en} · {formatFacultyDurationTag(f, lang)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#5E6878]">
                  {t('opRegSelectStanding')}
                </label>
                <select
                  data-testid="op-reg-year-select"
                  value={boundedRegYear}
                  onChange={(e) => setRegYear(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#D8D1C3] bg-[#FFFDF8] px-3 py-2 text-sm font-semibold text-[#14213D]"
                >
                  {regYearOptions.map((opt) => (
                    <option key={opt.year} value={opt.year}>
                      {lang === 'ar' ? opt.labelAr : opt.labelEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <FaceEnrollCamera requiredPoses={['center', 'left', 'right']} onComplete={setRegPoses} />

            <p className="rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-3.5 py-2.5 text-xs text-[#5E6878]">
              {t('opRegNextStepHint')}
            </p>

            <button
              type="button"
              disabled={scanBusy || regPoses.length < 3}
              onClick={handleSubmitProvisional}
              className="buc-btn-primary w-full py-3 text-sm"
            >
              {scanBusy ? t('opRegisteringBusy') : t('submitProvisional')}
            </button>
          </section>
        ) : (
          <div className="grid gap-5 lg:grid-cols-12">
            <section className="buc-card space-y-4 p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDeviceId('');
                      setCamFacing('user');
                      setMirrorPreview(true);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      camFacing === 'user' && !selectedDeviceId
                        ? 'bg-[#14213D] text-white'
                        : 'border border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
                    }`}
                  >
                    {t('opCamFront')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDeviceId('');
                      setCamFacing('environment');
                      setMirrorPreview(false);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold ${
                      camFacing === 'environment' && !selectedDeviceId
                        ? 'bg-[#14213D] text-white'
                        : 'border border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
                    }`}
                  >
                    {t('opCamRear')}
                  </button>
                  {videoDevices.length > 1 && (
                    <select
                      aria-label={t('opCamSelectLabel')}
                      value={selectedDeviceId}
                      onChange={(e) => setSelectedDeviceId(e.target.value)}
                      className="rounded-lg border border-[#D8D1C3] bg-[#FFFDF8] px-2 py-1 text-xs text-[#14213D]"
                    >
                      <option value="">{t('opCamSelectLabel')}</option>
                      {videoDevices.map((d, idx) => (
                        <option key={d.deviceId || idx} value={d.deviceId}>
                          {d.label || `Camera ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#3E4A5C]">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={mirrorPreview}
                      onChange={(e) => setMirrorPreview(e.target.checked)}
                      className="accent-[#B5570B]"
                    />
                    {t('opCamMirrorPreview')}
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5" title={t('opCamUnflipHint')}>
                    <input
                      type="checkbox"
                      checked={unflipCapture}
                      onChange={(e) => setUnflipCapture(e.target.checked)}
                      className="accent-[#B5570B]"
                    />
                    {t('opCamUnflipToggle')}
                  </label>
                </div>
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-[#D8D1C3] bg-[#14213D]">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`aspect-video w-full object-cover ${mirrorPreview ? '-scale-x-100' : ''}`}
                />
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
                {faceOverlayStamp && (
                  <div
                    data-testid="live-face-stamp"
                    style={{
                      left: `${faceOverlayStamp.cx * 100}%`,
                      top: `${faceOverlayStamp.cy * 100}%`,
                    }}
                    className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 transition-all duration-200"
                  >
                    {faceOverlayStamp.kind === 'scanning' ? (
                      <div className="flex h-16 w-16 animate-pulse items-center justify-center rounded-full border-4 border-[#F29B4A] bg-[#0B1220]/70 shadow-lg">
                        <ScanLine className="h-7 w-7 text-[#F29B4A]" />
                      </div>
                    ) : faceOverlayStamp.kind === 'accepted' ? (
                      <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-[#10B981]/95 shadow-2xl">
                        <Check className="h-11 w-11 stroke-[3.5] text-white" />
                      </div>
                    ) : (
                      <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-[#DC2626]/95 shadow-2xl">
                        <X className="h-11 w-11 stroke-[3.5] text-white" />
                      </div>
                    )}
                    <span
                      className={`max-w-[220px] truncate rounded-full px-3 py-1 text-center text-[11px] font-bold text-white shadow-md ${
                        faceOverlayStamp.kind === 'accepted'
                          ? 'bg-[#065F46]/95'
                          : faceOverlayStamp.kind === 'denied'
                          ? 'bg-[#991B1B]/95'
                          : 'bg-[#14213D]/90'
                      }`}
                    >
                      {faceOverlayStamp.label}
                    </span>
                  </div>
                )}
                <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between gap-2 rounded-lg bg-[#14213D]/85 px-3 py-1.5 text-xs text-[#FFFDF8]">
                  <span className="inline-flex items-center gap-2 truncate">
                    {autoScan && (
                      <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#10B981]" />
                    )}
                    {autoScan && liveWatchMsg ? liveWatchMsg : t(cameraStatusKey)}
                  </span>
                  <span className="shrink-0 font-mono" dir="ltr">
                    {bodyTrackMode ? 'YOLO11n + ByteTrack' : 'Face-Direct'}
                  </span>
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
                  {t('opScanEntryBtn')}
                </button>
                <button
                  type="button"
                  disabled={scanBusy}
                  onClick={() => handleManualScan('exit')}
                  className="buc-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-xs"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t('opScanExitBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setAutoScan((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    autoScan ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]' : 'border-[#D8D1C3] bg-[#EDE7DA] text-[#14213D]'
                  }`}
                >
                  <Activity className="h-4 w-4" />
                  {autoScan ? t('opAutoScanOn') : t('opAutoScanOff')}
                </button>
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                    soundEnabled ? 'border-[#065F46] bg-[#ECFDF5] text-[#065F46]' : 'border-[#D8D1C3] bg-[#FFFDF8] text-[#5E6878]'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  {soundEnabled ? t('opSoundToggleOn') : t('opSoundToggleOff')}
                </button>
                <button
                  type="button"
                  onClick={() => setBodyTrackMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    bodyTrackMode ? 'border-[#B5570B] bg-[#FFF3E6] text-[#994606]' : 'border-[#D8D1C3] bg-[#FFFDF8] text-[#3E4A5C]'
                  }`}
                >
                  {t('opBodyTrackBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => frameInputRef.current?.click()}
                  className="buc-btn-secondary inline-flex items-center gap-1.5 px-3 py-2.5 text-xs"
                >
                  <Upload className="h-4 w-4" />
                  {t('opUploadFrameBtn')}
                </button>
                <input
                  ref={frameInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadScanFrame}
                  className="hidden"
                />
              </div>
              <p className="text-[11px] text-[#5E6878]">{t('opLineTip')}</p>
            </section>

            <section className="buc-card p-5 lg:col-span-5">
              <h2 className="text-sm font-bold text-[#14213D]">{t('opRecentFeedTitle')}</h2>
              <div className="mt-3 space-y-2.5">
                {recentFeed.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#5E6878]">{t('opWaitingFirstScan')}</p>
                ) : (
                  recentFeed.map((item, idx) => (
                    <div
                      key={`${item.timestamp}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#14213D]">
                          {item.student ? item.student.full_name : t('opUnknownVisitor')}
                        </p>
                        <p className="font-mono text-[11px] text-[#5E6878]" dir="ltr">
                          {item.timestamp} · {item.event_type.toUpperCase()} · {Math.round(item.similarity * 100)}%
                          {item.offline ? ' · OFFLINE' : ''}
                        </p>
                        {item.denial_reason && (
                          <p className="mt-1 text-[11px] text-[#991B1B]">
                            {getSystemReasonLabel(item.denial_reason, lang)}
                          </p>
                        )}
                      </div>
                      <StatusBadge tone={item.access_granted ? 'success' : 'danger'}>
                        {item.access_granted ? t('opAllowedBadge') : t('opDeniedBadge')}
                      </StatusBadge>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </main>
      <PortalFooter />
    </div>
  );
}
