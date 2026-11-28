import { BBox, DetectedFace, Point2D, VISION_CONFIG } from './config';

export interface LetterboxMeta {
  scale: number;
  targetSize: number;
}

/**
 * Prepares RGBA frame -> letterboxed RGB Float32Array [1, 3, targetSize, targetSize]
 * with InsightFace SCRFD normalization: `(pixel - 127.5) / 128.0`.
 */
export function prepareScrfdInput(
  rgba: Uint8ClampedArray | Uint8Array,
  srcWidth: number,
  srcHeight: number,
  targetSize = VISION_CONFIG.detectorInputSize,
  outBuffer?: Float32Array
): { tensorData: Float32Array; meta: LetterboxMeta } {
  const area = targetSize * targetSize;
  const out = outBuffer && outBuffer.length === 3 * area ? outBuffer : new Float32Array(3 * area);
  if (srcWidth <= 0 || srcHeight <= 0) {
    out.fill(0);
    return { tensorData: out, meta: { scale: 1, targetSize } };
  }
  const imRatio = srcHeight / srcWidth;
  let newWidth: number;
  let newHeight: number;
  if (imRatio > 1) {
    newHeight = targetSize;
    newWidth = Math.max(1, Math.round(newHeight / imRatio));
  } else {
    newWidth = targetSize;
    newHeight = Math.max(1, Math.round(newWidth * imRatio));
  }

  const scale = newHeight / srcHeight;
  const zeroNorm = (0 - VISION_CONFIG.detectorMean) / VISION_CONFIG.detectorStd;
  out.fill(zeroNorm);

  const invScale = 1 / scale;
  const mean = VISION_CONFIG.detectorMean;
  const invStd = 1 / VISION_CONFIG.detectorStd;

  for (let y = 0; y < newHeight; y++) {
    const sy = Math.min(srcHeight - 1, Math.floor(y * invScale));
    for (let x = 0; x < newWidth; x++) {
      const sx = Math.min(srcWidth - 1, Math.floor(x * invScale));
      const srcIdx = (sy * srcWidth + sx) * 4;
      const dstIdx = y * targetSize + x;
      out[dstIdx] = (rgba[srcIdx] - mean) * invStd;
      out[area + dstIdx] = (rgba[srcIdx + 1] - mean) * invStd;
      out[2 * area + dstIdx] = (rgba[srcIdx + 2] - mean) * invStd;
    }
  }

  return { tensorData: out, meta: { scale, targetSize } };
}

export function iouBox(a: BBox, b: BBox): number {
  const xx1 = Math.max(a.x1, b.x1);
  const yy1 = Math.max(a.y1, b.y1);
  const xx2 = Math.min(a.x2, b.x2);
  const yy2 = Math.min(a.y2, b.y2);
  const w = Math.max(0, xx2 - xx1);
  const h = Math.max(0, yy2 - yy1);
  const inter = w * h;
  if (inter <= 0) return 0;
  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

const SCORE_NAMES = ['443', '468', '493'] as const;
const BBOX_NAMES = ['446', '471', '496'] as const;
const KPS_NAMES = ['449', '474', '499'] as const;
const STRIDES = [8, 16, 32] as const;
const NUM_ANCHORS = 2;

export function decodeScrfdOutputs(
  outputs: Record<string, { data: Float32Array }>,
  meta: LetterboxMeta,
  confThresh = 0.5,
  nmsThresh = 0.4
): DetectedFace[] {
  const candidates: DetectedFace[] = [];
  const invScale = 1 / meta.scale;

  for (let sIdx = 0; sIdx < STRIDES.length; sIdx++) {
    const stride = STRIDES[sIdx];
    const scores = outputs[SCORE_NAMES[sIdx]]?.data;
    const bboxes = outputs[BBOX_NAMES[sIdx]]?.data;
    const kps = outputs[KPS_NAMES[sIdx]]?.data;
    if (!scores || !bboxes || !kps) continue;

    const featH = Math.floor(meta.targetSize / stride);
    const featW = Math.floor(meta.targetSize / stride);
    let anchorIdx = 0;

    for (let y = 0; y < featH; y++) {
      const cy = y * stride;
      for (let x = 0; x < featW; x++) {
        const cx = x * stride;
        for (let a = 0; a < NUM_ANCHORS; a++) {
          if (anchorIdx >= scores.length) break;
          const score = scores[anchorIdx];
          if (score >= confThresh) {
            const bOff = anchorIdx * 4;
            const x1 = (cx - bboxes[bOff] * stride) * invScale;
            const y1 = (cy - bboxes[bOff + 1] * stride) * invScale;
            const x2 = (cx + bboxes[bOff + 2] * stride) * invScale;
            const y2 = (cy + bboxes[bOff + 3] * stride) * invScale;

            const kOff = anchorIdx * 10;
            const landmarks: [Point2D, Point2D, Point2D, Point2D, Point2D] = [
              { x: (cx + kps[kOff] * stride) * invScale, y: (cy + kps[kOff + 1] * stride) * invScale },
              { x: (cx + kps[kOff + 2] * stride) * invScale, y: (cy + kps[kOff + 3] * stride) * invScale },
              { x: (cx + kps[kOff + 4] * stride) * invScale, y: (cy + kps[kOff + 5] * stride) * invScale },
              { x: (cx + kps[kOff + 6] * stride) * invScale, y: (cy + kps[kOff + 7] * stride) * invScale },
              { x: (cx + kps[kOff + 8] * stride) * invScale, y: (cy + kps[kOff + 9] * stride) * invScale },
            ];

            candidates.push({
              box: { x1, y1, x2, y2, score },
              landmarks,
            });
          }
          anchorIdx++;
        }
      }
    }
  }

  candidates.sort((a, b) => b.box.score - a.box.score);
  const kept: DetectedFace[] = [];
  const suppressed = new Uint8Array(candidates.length);

  for (let i = 0; i < candidates.length; i++) {
    if (suppressed[i]) continue;
    kept.push(candidates[i]);
    for (let j = i + 1; j < candidates.length; j++) {
      if (!suppressed[j] && iouBox(candidates[i].box, candidates[j].box) > nmsThresh) {
        suppressed[j] = 1;
      }
    }
  }

  return kept;
}
