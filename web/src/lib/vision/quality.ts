import { BBox, Point2D, PoseLabel, VISION_CONFIG } from './config';

export type HeadPose = Exclude<PoseLabel, 'id_card'>;

export interface FaceQualityReport {
  ok: boolean;
  reason: string | null;
  pose: HeadPose;
  yawRatio: number;
  pitchRatio: number;
  blurVariance: number;
  luminance: number;
  qualityScore: number;
  livenessScore: number;
}

/**
 * Maps raw camera landmark pose into the user's on-screen perspective direction.
 * When preview uses CSS mirroring (-scale-x-100) without flipping canvas pixels,
 * raw 'left' maps to screen 'right' and vice versa.
 */
export function resolveScreenPose(
  rawPose: HeadPose,
  previewMirrored: boolean,
  canvasFlipped: boolean
): HeadPose {
  const netFlipped = previewMirrored !== canvasFlipped;
  if (!netFlipped) return rawPose;
  if (rawPose === 'left') return 'right';
  if (rawPose === 'right') return 'left';
  return rawPose;
}

/**
 * Checks whether the current screen-normalized head pose satisfies the requested capture step.
 */
export function doesPoseSatisfyStep(
  detectedScreenPose: HeadPose,
  targetPose: HeadPose,
  alreadyCapturedScreenPoses: readonly HeadPose[] = []
): boolean {
  if (targetPose === 'center') return detectedScreenPose === 'center';
  if (detectedScreenPose === targetPose) return true;
  if (
    (targetPose === 'left' || targetPose === 'right') &&
    (detectedScreenPose === 'left' || detectedScreenPose === 'right')
  ) {
    return !alreadyCapturedScreenPoses.includes(detectedScreenPose);
  }
  return false;
}

/**
 * Estimates yaw & pitch purely from 5 SCRFD landmarks:
 *   [0] left eye, [1] right eye, [2] nose tip, [3] left mouth, [4] right mouth.
 */
export function estimatePoseFromLandmarks(
  landmarks: readonly Point2D[],
  _box: BBox
): { pose: Exclude<PoseLabel, 'id_card'>; yawRatio: number; pitchRatio: number } {
  const [le, re, nose, lm, rm] = landmarks;
  const eyeDistX = Math.max(8, Math.abs(re.x - le.x));
  const eyeMidX = (le.x + re.x) * 0.5;
  const eyeMidY = (le.y + re.y) * 0.5;
  const mouthMidY = (lm.y + rm.y) * 0.5;
  const faceVerticalSpan = Math.max(8, mouthMidY - eyeMidY);

  // Positive yawRatio: nose shifts right of eye midpoint; Negative: shifts left
  const yawRatio = (nose.x - eyeMidX) / eyeDistX;
  // Normalized vertical position of nose between eyes (0) and mouth (1); neutral ~0.48
  const pitchRatio = (nose.y - eyeMidY) / faceVerticalSpan;

  if (yawRatio <= -0.22) return { pose: 'left', yawRatio, pitchRatio };
  if (yawRatio >= 0.22) return { pose: 'right', yawRatio, pitchRatio };
  if (pitchRatio <= 0.36) return { pose: 'up', yawRatio, pitchRatio };
  if (pitchRatio >= 0.72) return { pose: 'down', yawRatio, pitchRatio };
  return { pose: 'center', yawRatio, pitchRatio };
}

/**
 * Computes grayscale Laplacian sharpness variance and mean luminance inside detected face box.
 */
export function analyzeCropSharpnessAndLuma(
  rgba: Uint8ClampedArray | Uint8Array,
  frameWidth: number,
  frameHeight: number,
  box: BBox
): { blurVariance: number; luminance: number; contrastStd: number } {
  const x0 = Math.max(1, Math.floor(box.x1));
  const y0 = Math.max(1, Math.floor(box.y1));
  const x1 = Math.min(frameWidth - 2, Math.floor(box.x2));
  const y1 = Math.min(frameHeight - 2, Math.floor(box.y2));

  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 8 || h < 8) {
    return { blurVariance: 0, luminance: 0, contrastStd: 0 };
  }

  const step = Math.max(1, Math.floor(Math.max(w, h) / 48));
  let count = 0;
  let lumaSum = 0;
  let lumaSqSum = 0;
  let lapSum = 0;
  let lapSqSum = 0;

  const lumaAt = (x: number, y: number): number => {
    const idx = (y * frameWidth + x) * 4;
    return 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
  };

  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const c = lumaAt(x, y);
      lumaSum += c;
      lumaSqSum += c * c;

      const lap =
        lumaAt(x - 1, y) +
        lumaAt(x + 1, y) +
        lumaAt(x, y - 1) +
        lumaAt(x, y + 1) -
        4 * c;
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }

  if (count === 0) return { blurVariance: 0, luminance: 0, contrastStd: 0 };
  const luminance = lumaSum / count;
  const lumaVar = Math.max(0, lumaSqSum / count - luminance * luminance);
  const lapMean = lapSum / count;
  const blurVariance = Math.max(0, lapSqSum / count - lapMean * lapMean);

  return {
    blurVariance: Math.round(blurVariance * 100) / 100,
    luminance: Math.round(luminance * 100) / 100,
    contrastStd: Math.round(Math.sqrt(lumaVar) * 100) / 100,
  };
}

export function evaluateFaceQuality(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  box: BBox,
  landmarks: readonly Point2D[]
): FaceQualityReport {
  const faceW = box.x2 - box.x1;
  const faceH = box.y2 - box.y1;
  const { pose, yawRatio, pitchRatio } = estimatePoseFromLandmarks(landmarks, box);
  const { blurVariance, luminance, contrastStd } = analyzeCropSharpnessAndLuma(
    rgba,
    width,
    height,
    box
  );

  let reason: string | null = null;
  if (Math.min(faceW, faceH) < VISION_CONFIG.minFaceBoxPx) {
    reason = `FACE_TOO_SMALL: Move closer (${Math.round(Math.min(faceW, faceH))}px < ${VISION_CONFIG.minFaceBoxPx}px).`;
  } else if (blurVariance < VISION_CONFIG.minBlurVariance) {
    reason = `POOR_SHARPNESS: Hold camera steady (sharpness ${Math.round(blurVariance)}).`;
  } else if (luminance < VISION_CONFIG.minLuma) {
    reason = 'LOW_LIGHT: Face area is too dark.';
  } else if (luminance > VISION_CONFIG.maxLuma) {
    reason = 'OVEREXPOSED: Avoid strong backlight or glare.';
  } else if (contrastStd < 12) {
    reason = 'FLAT_TEXTURE: Low skin/contrast detail (possible screen/print spoof).';
  }

  // Heuristic physical texture + crispness score bounded [0..1]
  const livenessScore = Math.min(
    1,
    Math.max(0, (Math.min(blurVariance, 250) / 250) * 0.5 + (Math.min(contrastStd, 55) / 55) * 0.5)
  );
  const qualityScore = Math.round(
    Math.min(100, (Math.min(faceW, 200) / 200) * 35 + livenessScore * 65) * 100
  ) / 100;

  return {
    ok: reason === null,
    reason,
    pose,
    yawRatio: Math.round(yawRatio * 1000) / 1000,
    pitchRatio: Math.round(pitchRatio * 1000) / 1000,
    blurVariance,
    luminance,
    qualityScore,
    livenessScore: Math.round(livenessScore * 10000) / 10000,
  };
}
