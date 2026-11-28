import { Point2D, VISION_CONFIG } from './config';

// Exact canonical 112x112 InsightFace ArcFace destination landmarks
export const ARCFACE_DST: readonly Point2D[] = [
  { x: 38.2946, y: 51.6963 }, // Left eye
  { x: 73.5318, y: 51.5014 }, // Right eye
  { x: 56.0252, y: 71.7366 }, // Nose tip
  { x: 41.5493, y: 92.3655 }, // Left mouth corner
  { x: 70.7299, y: 92.2041 }, // Right mouth corner
];

export type AffineMatrix2x3 = [number, number, number, number, number, number];

/**
 * Closed-form 2D similarity transform (Umeyama / Procrustes) aligning N source landmarks
 * to canonical ArcFace 112x112 destination coordinates.
 * Equivalent to skimage.transform.SimilarityTransform().estimate(src, dst).
 *
 * Returns [a, -b, tx, b, a, ty] so:
 *   x' = a * x - b * y + tx
 *   y' = b * x + a * y + ty
 */
export function estimateSimilarityTransform(
  src: readonly Point2D[],
  dst: readonly Point2D[] = ARCFACE_DST
): AffineMatrix2x3 {
  const n = Math.min(src.length, dst.length);
  if (n < 2) {
    return [1, 0, 0, 0, 1, 0];
  }

  let meanSx = 0;
  let meanSy = 0;
  let meanDx = 0;
  let meanDy = 0;
  for (let i = 0; i < n; i++) {
    meanSx += src[i].x;
    meanSy += src[i].y;
    meanDx += dst[i].x;
    meanDy += dst[i].y;
  }
  meanSx /= n;
  meanSy /= n;
  meanDx /= n;
  meanDy /= n;

  let srcVar = 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    const sx = src[i].x - meanSx;
    const sy = src[i].y - meanSy;
    const dx = dst[i].x - meanDx;
    const dy = dst[i].y - meanDy;
    srcVar += sx * sx + sy * sy;
    sumA += sx * dx + sy * dy;
    sumB += sx * dy - sy * dx;
  }

  if (srcVar < 1e-10) {
    return [1, 0, 0, 0, 1, 0];
  }

  const a = sumA / srcVar;
  const b = sumB / srcVar;
  const tx = meanDx - (a * meanSx - b * meanSy);
  const ty = meanDy - (b * meanSx + a * meanSy);

  return [a, -b, tx, b, a, ty];
}

export function invertAffine2x3(m: AffineMatrix2x3): AffineMatrix2x3 {
  const [m00, m01, tx, m10, m11, ty] = m;
  const det = m00 * m11 - m01 * m10;
  if (Math.abs(det) < 1e-12) {
    return [1, 0, 0, 0, 1, 0];
  }
  const invDet = 1 / det;
  const i00 = m11 * invDet;
  const i01 = -m01 * invDet;
  const i10 = -m10 * invDet;
  const i11 = m00 * invDet;
  const itx = -(i00 * tx + i01 * ty);
  const ity = -(i10 * tx + i11 * ty);
  return [i00, i01, itx, i10, i11, ity];
}

/**
 * Bilinear warp from RGBA ImageData directly into a normalized NCHW Float32Array [1, 3, 112, 112]
 * with RGB channel order matching InsightFace ArcFaceONNX (`(val - 127.5) / 127.5`, `swapRB=True`).
 */
export function warpAffineToArcFaceCHW(
  rgba: Uint8ClampedArray | Uint8Array,
  srcWidth: number,
  srcHeight: number,
  landmarks: readonly Point2D[],
  outBuffer?: Float32Array
): Float32Array {
  const size = VISION_CONFIG.embedderInputSize;
  const area = size * size;
  const out = outBuffer && outBuffer.length === 3 * area ? outBuffer : new Float32Array(3 * area);
  if (srcWidth <= 0 || srcHeight <= 0) {
    out.fill(0);
    return out;
  }

  const forwardM = estimateSimilarityTransform(landmarks, ARCFACE_DST);
  const [i00, i01, itx, i10, i11, ity] = invertAffine2x3(forwardM);
  const mean = VISION_CONFIG.embedderMean;
  const invStd = 1.0 / VISION_CONFIG.embedderStd;

  for (let dstY = 0; dstY < size; dstY++) {
    for (let dstX = 0; dstX < size; dstX++) {
      const sx = i00 * dstX + i01 * dstY + itx;
      const sy = i10 * dstX + i11 * dstY + ity;
      const outIdx = dstY * size + dstX;

      if (sx < -0.5 || sy < -0.5 || sx > srcWidth - 0.5 || sy > srcHeight - 0.5) {
        // borderValue = 0.0 -> (0 - 127.5) / 127.5
        const zeroNorm = (0 - mean) * invStd;
        out[outIdx] = zeroNorm;
        out[area + outIdx] = zeroNorm;
        out[2 * area + outIdx] = zeroNorm;
        continue;
      }

      const cx = Math.max(0, Math.min(srcWidth - 1, sx));
      const cy = Math.max(0, Math.min(srcHeight - 1, sy));
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(srcWidth - 1, x0 + 1);
      const y1 = Math.min(srcHeight - 1, y0 + 1);
      const fx = cx - x0;
      const fy = cy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const p00 = (y0 * srcWidth + x0) * 4;
      const p10 = (y0 * srcWidth + x1) * 4;
      const p01 = (y1 * srcWidth + x0) * 4;
      const p11 = (y1 * srcWidth + x1) * 4;

      const r = rgba[p00] * w00 + rgba[p10] * w10 + rgba[p01] * w01 + rgba[p11] * w11;
      const g = rgba[p00 + 1] * w00 + rgba[p10 + 1] * w10 + rgba[p01 + 1] * w01 + rgba[p11 + 1] * w11;
      const b = rgba[p00 + 2] * w00 + rgba[p10 + 2] * w10 + rgba[p01 + 2] * w01 + rgba[p11 + 2] * w11;

      out[outIdx] = (r - mean) * invStd;
      out[area + outIdx] = (g - mean) * invStd;
      out[2 * area + outIdx] = (b - mean) * invStd;
    }
  }

  return out;
}

export function l2Normalize(vec: ArrayLike<number>): Float32Array {
  const out = new Float32Array(vec.length);
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 1e-10) {
    const inv = 1 / norm;
    for (let i = 0; i < vec.length; i++) {
      out[i] = vec[i] * inv;
    }
  }
  return out;
}
