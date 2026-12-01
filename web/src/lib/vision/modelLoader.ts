'use client';

import * as ort from 'onnxruntime-web';
import { BBox, DetectedFace, VISION_CONFIG } from './config';
import { l2Normalize, warpAffineToArcFaceCHW } from './aligner';
import { evaluateFaceQuality, FaceQualityReport } from './quality';
import { decodeScrfdOutputs, prepareScrfdInput } from './scrfd';
import { decodeYoloPersons, prepareYoloInput } from './yolo';

let ortInitialized = false;
let detectorPromise: Promise<ort.InferenceSession> | null = null;
let embedderPromise: Promise<ort.InferenceSession> | null = null;
let yoloPromise: Promise<ort.InferenceSession> | null = null;

function configureOrtEnv(): void {
  if (ortInitialized) return;
  ort.env.wasm.wasmPaths = '/ort/';
  ort.env.wasm.numThreads = 1; // Deterministic offline WASM without COOP/COEP breakages
  ortInitialized = true;
}

async function createSessionSafe(url: string): Promise<ort.InferenceSession> {
  configureOrtEnv();
  return ort.InferenceSession.create(url, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  });
}

export function preloadFaceModels(): Promise<[ort.InferenceSession, ort.InferenceSession]> {
  if (!detectorPromise) {
    detectorPromise = createSessionSafe(VISION_CONFIG.models.detector).catch((err) => {
      detectorPromise = null;
      throw err;
    });
  }
  if (!embedderPromise) {
    embedderPromise = createSessionSafe(VISION_CONFIG.models.embedder).catch((err) => {
      embedderPromise = null;
      throw err;
    });
  }
  return Promise.all([detectorPromise, embedderPromise]);
}

export function preloadBodyModel(): Promise<ort.InferenceSession> {
  if (!yoloPromise) {
    yoloPromise = createSessionSafe(VISION_CONFIG.models.bodyTracker).catch((err) => {
      yoloPromise = null;
      throw err;
    });
  }
  return yoloPromise;
}

export interface AnalyzedFaceFrame {
  face: DetectedFace;
  quality: FaceQualityReport;
  embedding: Float32Array;
}

const detInputSize = VISION_CONFIG.detectorInputSize;
const sharedDetBuffer = new Float32Array(3 * detInputSize * detInputSize);
const sharedRecBuffer = new Float32Array(3 * 112 * 112);
const sharedYoloBuffer = new Float32Array(3 * VISION_CONFIG.yoloInputSize * VISION_CONFIG.yoloInputSize);

// Async lock serializes access to shared static Float32Array inference buffers & WASM sessions
let visionQueue: Promise<unknown> = Promise.resolve();

function withVisionLock<T>(task: () => Promise<T>): Promise<T> {
  const run = visionQueue.then(task, task);
  visionQueue = run.catch(() => undefined);
  return run;
}

function disposeOutputs(outputs: ort.InferenceSession.ReturnType): void {
  for (const key of Object.keys(outputs)) {
    try {
      outputs[key]?.dispose();
    } catch {
      // Ignore already-disposed tensor
    }
  }
}

export function faceCenterInsideBox(face: DetectedFace, outerBox: BBox): boolean {
  const cx = (face.box.x1 + face.box.x2) * 0.5;
  const cy = (face.box.y1 + face.box.y2) * 0.5;
  return cx >= outerBox.x1 && cx <= outerBox.x2 && cy >= outerBox.y1 && cy <= outerBox.y2;
}

async function runScrfdDetection(
  detector: ort.InferenceSession,
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  maxFaces: number,
  filterInBox?: BBox
): Promise<DetectedFace[]> {
  const { tensorData, meta } = prepareScrfdInput(rgba, width, height, detInputSize, sharedDetBuffer);
  let detTensor: ort.Tensor | null = null;
  let detOutputs: ort.InferenceSession.ReturnType | null = null;
  try {
    detTensor = new ort.Tensor('float32', tensorData, [1, 3, detInputSize, detInputSize]);
    detOutputs = await detector.run({ 'input.1': detTensor });
    const outViews: Record<string, { data: Float32Array }> = {};
    for (const name of Object.keys(detOutputs)) {
      outViews[name] = { data: detOutputs[name].data as Float32Array };
    }
    const rawFaces = decodeScrfdOutputs(outViews, meta, 0.5, 0.4);
    return (filterInBox ? rawFaces.filter((f) => faceCenterInsideBox(f, filterInBox)) : rawFaces).slice(0, maxFaces);
  } finally {
    detTensor?.dispose();
    if (detOutputs) disposeOutputs(detOutputs);
  }
}

/**
 * Lightweight SCRFD-only pose & quality probe for live UI guidance without running ArcFace.
 */
export function inspectFacePoseQuick(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Promise<{ faceCount: number; quality: FaceQualityReport | null }> {
  return withVisionLock(async () => {
    if (width <= 0 || height <= 0) return { faceCount: 0, quality: null };
    const [detector] = await preloadFaceModels();
    const faces = await runScrfdDetection(detector, rgba, width, height, 2);
    if (faces.length !== 1) return { faceCount: faces.length, quality: null };
    const f = faces[0];
    return {
      faceCount: 1,
      quality: evaluateFaceQuality(rgba, width, height, f.box, f.landmarks),
    };
  });
}

export function detectAndEmbedFaces(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  maxFaces = 3,
  filterInBox?: BBox
): Promise<AnalyzedFaceFrame[]> {
  return withVisionLock(async () => {
    if (width <= 0 || height <= 0) return [];
    const [detector, embedder] = await preloadFaceModels();
    const faces = await runScrfdDetection(detector, rgba, width, height, maxFaces, filterInBox);

    const results: AnalyzedFaceFrame[] = [];
    for (const face of faces) {
      const quality = evaluateFaceQuality(rgba, width, height, face.box, face.landmarks);
      const cropChw = warpAffineToArcFaceCHW(rgba, width, height, face.landmarks, sharedRecBuffer);

      let recTensor: ort.Tensor | null = null;
      let recOutputs: ort.InferenceSession.ReturnType | null = null;
      try {
        recTensor = new ort.Tensor('float32', cropChw, [1, 3, 112, 112]);
        recOutputs = await embedder.run({ 'input.1': recTensor });
        const raw = recOutputs['516'].data as Float32Array;
        const embedding = l2Normalize(raw);
        results.push({ face, quality, embedding });
      } finally {
        recTensor?.dispose();
        if (recOutputs) disposeOutputs(recOutputs);
      }
    }

    return results;
  });
}

export function detectBodyPersons(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Promise<BBox[]> {
  return withVisionLock(async () => {
    if (width <= 0 || height <= 0) return [];
    const session = await preloadBodyModel();
    const { tensorData, meta } = prepareYoloInput(
      rgba,
      width,
      height,
      VISION_CONFIG.yoloInputSize,
      sharedYoloBuffer
    );

    let inputTensor: ort.Tensor | null = null;
    let outputs: ort.InferenceSession.ReturnType | null = null;
    try {
      inputTensor = new ort.Tensor('float32', tensorData, [
        1,
        3,
        VISION_CONFIG.yoloInputSize,
        VISION_CONFIG.yoloInputSize,
      ]);
      outputs = await session.run({ images: inputTensor });
      const out = outputs['output0'];
      const numAnchors = out.dims[2] ?? 3549;
      return decodeYoloPersons(out.data as Float32Array, numAnchors, meta, 0.30, 0.45);
    } finally {
      inputTensor?.dispose();
      if (outputs) disposeOutputs(outputs);
    }
  });
}
