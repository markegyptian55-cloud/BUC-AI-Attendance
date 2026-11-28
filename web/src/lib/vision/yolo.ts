import { BBox, VISION_CONFIG } from './config';
import { iouBox } from './scrfd';

export interface YoloLetterboxMeta {
  scale: number;
  padX: number;
  padY: number;
  size: number;
}

/**
 * Prepares RGBA frame -> letterboxed RGB Float32Array [1, 3, 416, 416] scaled to [0, 1] for YOLO11n.
 */
export function prepareYoloInput(
  rgba: Uint8ClampedArray | Uint8Array,
  srcWidth: number,
  srcHeight: number,
  size = VISION_CONFIG.yoloInputSize,
  outBuffer?: Float32Array
): { tensorData: Float32Array; meta: YoloLetterboxMeta } {
  const scale = Math.min(size / srcWidth, size / srcHeight);
  const newW = Math.round(srcWidth * scale);
  const newH = Math.round(srcHeight * scale);
  const padX = Math.floor((size - newW) / 2);
  const padY = Math.floor((size - newH) / 2);

  const area = size * size;
  const out = outBuffer && outBuffer.length === 3 * area ? outBuffer : new Float32Array(3 * area);
  out.fill(114 / 255); // Ultralytics grey letterbox pad (114/255)

  const invScale = 1 / scale;
  const inv255 = 1 / 255;

  for (let y = 0; y < newH; y++) {
    const sy = Math.min(srcHeight - 1, Math.floor(y * invScale));
    const dy = y + padY;
    for (let x = 0; x < newW; x++) {
      const sx = Math.min(srcWidth - 1, Math.floor(x * invScale));
      const dx = x + padX;
      const srcIdx = (sy * srcWidth + sx) * 4;
      const dstIdx = dy * size + dx;
      out[dstIdx] = rgba[srcIdx] * inv255;
      out[area + dstIdx] = rgba[srcIdx + 1] * inv255;
      out[2 * area + dstIdx] = rgba[srcIdx + 2] * inv255;
    }
  }

  return { tensorData: out, meta: { scale, padX, padY, size } };
}

/**
 * Decodes YOLO11n ONNX output [1, 84, 3549] filtering strictly class 0 (person).
 */
export function decodeYoloPersons(
  outputData: Float32Array,
  numAnchors: number,
  meta: YoloLetterboxMeta,
  confThresh = 0.30,
  nmsThresh = 0.45
): BBox[] {
  const candidates: BBox[] = [];
  const invScale = 1 / meta.scale;

  for (let i = 0; i < numAnchors; i++) {
    const personScore = outputData[4 * numAnchors + i];
    if (personScore < confThresh) continue;

    const cx = outputData[i];
    const cy = outputData[numAnchors + i];
    const w = outputData[2 * numAnchors + i];
    const h = outputData[3 * numAnchors + i];

    const x1 = (cx - w * 0.5 - meta.padX) * invScale;
    const y1 = (cy - h * 0.5 - meta.padY) * invScale;
    const x2 = (cx + w * 0.5 - meta.padX) * invScale;
    const y2 = (cy + h * 0.5 - meta.padY) * invScale;

    if (x2 > x1 && y2 > y1) {
      candidates.push({ x1, y1, x2, y2, score: personScore });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const kept: BBox[] = [];
  const suppressed = new Uint8Array(candidates.length);

  for (let i = 0; i < candidates.length; i++) {
    if (suppressed[i]) continue;
    kept.push(candidates[i]);
    for (let j = i + 1; j < candidates.length; j++) {
      if (!suppressed[j] && iouBox(candidates[i], candidates[j]) > nmsThresh) {
        suppressed[j] = 1;
      }
    }
  }

  return kept;
}
