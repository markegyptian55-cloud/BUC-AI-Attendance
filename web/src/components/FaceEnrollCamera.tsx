'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, RotateCcw, Upload } from 'lucide-react';
import { PoseLabel, VISION_CONFIG } from '@/lib/vision/config';
import { detectAndEmbedFaces } from '@/lib/vision/modelLoader';
import { cosineSimilarity } from '@/lib/offline/gateOfflineDb';
import { useLang } from '@/components/LanguageProvider';
import { getSystemReasonLabel, TranslationKey } from '@/lib/i18n';

export interface CapturedPoseSample {
  pose_label: Exclude<PoseLabel, 'id_card'>;
  quality_score: number;
  blur_score: number;
  liveness_score: number;
  vector: number[];
  is_representative: boolean;
  blob: Blob;
  previewUrl: string;
}

const POSE_PROMPT_KEYS: Record<Exclude<PoseLabel, 'id_card'>, TranslationKey> = {
  center: 'posePromptCenter',
  left: 'posePromptLeft',
  right: 'posePromptRight',
  up: 'posePromptUp',
  down: 'posePromptDown',
};

const POSE_CHIP_KEYS: Record<Exclude<PoseLabel, 'id_card'>, TranslationKey> = {
  center: 'poseCenterLabel',
  left: 'poseLeftLabel',
  right: 'poseRightLabel',
  up: 'poseUpLabel',
  down: 'poseDownLabel',
};

export function FaceEnrollCamera({
  requiredPoses = ['center', 'left', 'right', 'up', 'down'],
  onComplete,
}: {
  requiredPoses?: Array<Exclude<PoseLabel, 'id_card'>>;
  onComplete: (samples: CapturedPoseSample[]) => void;
}) {
  const { lang, t } = useLang();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlsRef = useRef<string[]>([]);

  const [captured, setCaptured] = useState<CapturedPoseSample[]>([]);
  const [statusKey, setStatusKey] = useState<TranslationKey>('camInitializing');
  const [customStatus, setCustomStatus] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [mirrorPreview, setMirrorPreview] = useState(true);
  const [unflipCapture, setUnflipCapture] = useState(false);

  const nextPoseIndex = captured.length;
  const targetPose =
    nextPoseIndex < requiredPoses.length ? requiredPoses[nextPoseIndex] : null;
  const targetPoseRef = useRef(targetPose);
  useEffect(() => {
    targetPoseRef.current = targetPose;
  }, [targetPose]);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function startCamera() {
      stopStream();
      setCameraReady(false);
      try {
        const videoConstraint: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { facingMode, width: { ideal: 640 }, height: { ideal: 480 } };
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (navigator.mediaDevices.enumerateDevices) {
          const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          if (active) {
            setVideoDevices(devs.filter((d) => d.kind === 'videoinput'));
          }
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
          setCameraReady(true);
          setCustomStatus(null);
          setStatusKey('camReady');
        }
      } catch {
        setCustomStatus(null);
        setStatusKey('camBlockedFallback');
      }
    }
    void startCamera();
    return () => {
      active = false;
      stopStream();
    };
  }, [facingMode, selectedDeviceId, stopStream]);

  const processFramePixels = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      canvas: HTMLCanvasElement,
      strictPoseMatch: boolean
    ) => {
      const target = targetPoseRef.current;
      if (!target) return;

      const results = await detectAndEmbedFaces(rgba, width, height, 2);
      if (results.length === 0) {
        setErrorMsg(
          getSystemReasonLabel('NO_FACE_DETECTED: Center your face clearly in well-lit frame.', lang)
        );
        return;
      }
      if (results.length > 1) {
        setErrorMsg(
          getSystemReasonLabel(
            'MULTIPLE_FACES_DETECTED: Only one person should appear during enrollment.',
            lang
          )
        );
        return;
      }

      const { quality, embedding } = results[0];
      if (!quality.ok) {
        setErrorMsg(getSystemReasonLabel(quality.reason || 'Image quality check failed.', lang));
        return;
      }

      if (strictPoseMatch && target !== 'center' && quality.pose === 'center') {
        setErrorMsg(
          lang === 'ar'
            ? `${t(POSE_PROMPT_KEYS[target])} (الزاوية المرصودة: أمام)`
            : `POSE_HINT: Please ${t(POSE_PROMPT_KEYS[target]).toLowerCase()} (detected ${quality.pose}).`
        );
        return;
      }

      for (const prev of captured) {
        const sim = cosineSimilarity(embedding, prev.vector);
        if (sim < VISION_CONFIG.crossPoseConsistencyFloor) {
          setErrorMsg(
            lang === 'ar'
              ? `تباين في الهوية (${sim.toFixed(2)}): الوجه الملتقط لا يطابق الزاوية الأولى. أعد المحاولة.`
              : `CROSS_POSE_MISMATCH (${sim.toFixed(2)}): Detected face differs from initial angle. Restart capture.`
          );
          return;
        }
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode sample frame'))),
          'image/jpeg',
          0.9
        );
      });
      const previewUrl = URL.createObjectURL(blob);

      previewUrlsRef.current.push(previewUrl);
      const sample: CapturedPoseSample = {
        pose_label: target,
        quality_score: quality.qualityScore,
        blur_score: quality.blurVariance,
        liveness_score: quality.livenessScore,
        vector: Array.from(embedding),
        is_representative: target === 'center',
        blob,
        previewUrl,
      };

      const nextList = [...captured, sample];
      setCaptured(nextList);
      setErrorMsg(null);
      setCustomStatus(`${t(POSE_CHIP_KEYS[target])} · ${t('camCapturedMsg')} ${quality.qualityScore}%`);

      if (nextList.length >= requiredPoses.length) {
        stopStream();
        onComplete(nextList);
      }
    },
    [captured, lang, onComplete, requiredPoses.length, stopStream, t]
  );

  async function handleCaptureClick(strictPoseMatch = false) {
    if (!videoRef.current || !targetPose || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const video = videoRef.current;
      const w = video.videoWidth || 640;
      const h = video.videoHeight || 480;
      const canvas = canvasRef.current || document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (unflipCapture) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();
      const imageData = ctx.getImageData(0, 0, w, h);
      await processFramePixels(imageData.data, w, h, canvas, strictPoseMatch);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !targetPose) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(640 / bmp.width, 640 / bmp.height, 1);
      const w = Math.max(112, Math.round(bmp.width * scale));
      const h = Math.max(112, Math.round(bmp.height * scale));
      const canvas = canvasRef.current || document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const imageData = ctx.getImageData(0, 0, w, h);
      await processFramePixels(imageData.data, w, h, canvas, false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrGeneric'));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  function handleReset() {
    captured.forEach((c) => URL.revokeObjectURL(c.previewUrl));
    setCaptured([]);
    setErrorMsg(null);
    setCustomStatus(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {requiredPoses.map((pose, idx) => {
            const done = idx < captured.length;
            const current = idx === captured.length;
            return (
              <span
                key={pose}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  done
                    ? 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                    : current
                    ? 'bg-[#B5570B] text-white'
                    : 'bg-[#EDE7DA] text-[#5E6878]'
                }`}
              >
                {done ? `✓ ${t(POSE_CHIP_KEYS[pose])}` : t(POSE_CHIP_KEYS[pose])}
              </span>
            );
          })}
        </div>
        {captured.length > 0 && (
          <button
            type="button"
            onClick={handleReset}
            className="buc-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('camResetPoses')}
          </button>
        )}
      </div>

      {targetPose && (
        <div className="rounded-xl border border-[#F29B4A] bg-[#FFF3E6] px-4 py-2.5 text-sm font-semibold text-[#994606]">
          {t('camStepLabel')} {nextPoseIndex + 1}/{requiredPoses.length}: {t(POSE_PROMPT_KEYS[targetPose])}
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Camera Orientation & Hardware Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DFD3] bg-[#F7F5EF] px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedDeviceId('');
              setFacingMode('user');
              setMirrorPreview(true);
            }}
            className={`rounded-lg px-2.5 py-1 font-semibold ${
              facingMode === 'user' && !selectedDeviceId
                ? 'bg-[#14213D] text-white'
                : 'bg-[#FFFDF8] text-[#3E4A5C] border border-[#D8D1C3]'
            }`}
          >
            {t('opCamFront')}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedDeviceId('');
              setFacingMode('environment');
              setMirrorPreview(false);
            }}
            className={`rounded-lg px-2.5 py-1 font-semibold ${
              facingMode === 'environment' && !selectedDeviceId
                ? 'bg-[#14213D] text-white'
                : 'bg-[#FFFDF8] text-[#3E4A5C] border border-[#D8D1C3]'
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
        <canvas ref={canvasRef} className="hidden" />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-48 w-36 rounded-[50%] border-2 border-dashed border-[#F29B4A]/90 shadow-[0_0_0_9999px_rgba(20,33,61,0.22)]" />
        </div>
        <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between rounded-lg bg-[#14213D]/80 px-3 py-1.5 text-xs text-[#FFFDF8]">
          <span>{customStatus ?? t(statusKey)}</span>
          <span className="tabular-nums font-mono" dir="ltr">
            {captured.length}/{requiredPoses.length}
          </span>
        </div>
      </div>

      {targetPose && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!cameraReady || busy}
            onClick={() => handleCaptureClick(true)}
            className="buc-btn-primary inline-flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-sm"
          >
            <Camera className="h-4 w-4" />
            {busy ? t('camAnalyzing') : `${t('camCaptureBtn')} ${t(POSE_CHIP_KEYS[targetPose])}`}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="buc-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
          >
            <Upload className="h-4 w-4" />
            {t('camUploadBtn')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
        </div>
      )}

      {captured.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {captured.map((item) => (
            <div
              key={item.pose_label}
              className="overflow-hidden rounded-xl border border-[#D8D1C3] bg-[#FFFDF8]"
            >
              <img
                src={item.previewUrl}
                alt={t(POSE_CHIP_KEYS[item.pose_label])}
                className="aspect-square w-full object-cover"
              />
              <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-[#14213D]">
                <span>{t(POSE_CHIP_KEYS[item.pose_label])}</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-[#065F46]" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
