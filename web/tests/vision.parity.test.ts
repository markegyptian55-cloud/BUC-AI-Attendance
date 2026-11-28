import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-web';
import { describe, expect, it } from 'vitest';
import {
  estimateSimilarityTransform,
  l2Normalize,
  warpAffineToArcFaceCHW,
} from '../src/lib/vision/aligner';
import { VISION_CONFIG } from '../src/lib/vision/config';
import { evaluateFaceQuality } from '../src/lib/vision/quality';
import { decodeScrfdOutputs, iouBox, prepareScrfdInput } from '../src/lib/vision/scrfd';
import { decodeYoloPersons, prepareYoloInput } from '../src/lib/vision/yolo';
import { cosineSimilarity } from '../src/lib/offline/gateOfflineDb';

interface ParityFixture {
  width: number;
  height: number;
  rgbaBase64: string;
  pyBox: number[];
  pyLandmarks: number[][];
  pyEmbedding: number[];
}

describe('Edge AI Vision Pipeline JS vs Python InsightFace Parity', () => {
  it('reproduces Python SCRFD-500M detection and w600k_mbf 512-d embedding with cosine >= 0.995', async () => {
    const fixturePath = path.resolve(__dirname, 'fixtures/parity_ref.json');
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as ParityFixture;
    const rgba = new Uint8ClampedArray(Buffer.from(fixture.rgbaBase64, 'base64'));

    const detModelPath = path.resolve(__dirname, '../public/models/det_500m.onnx');
    const recModelPath = path.resolve(__dirname, '../public/models/w600k_mbf.onnx');

    const detSession = await ort.InferenceSession.create(detModelPath, { executionProviders: ['wasm'], logSeverityLevel: 3 });
    const recSession = await ort.InferenceSession.create(recModelPath, { executionProviders: ['wasm'], logSeverityLevel: 3 });

    // 1. Run JS SCRFD-500M detector
    const { tensorData, meta } = prepareScrfdInput(rgba, fixture.width, fixture.height, VISION_CONFIG.detectorInputSize);
    const detTensor = new ort.Tensor('float32', tensorData, [1, 3, VISION_CONFIG.detectorInputSize, VISION_CONFIG.detectorInputSize]);
    const detOuts = await detSession.run({ 'input.1': detTensor });
    const views: Record<string, { data: Float32Array }> = {};
    for (const k of Object.keys(detOuts)) {
      views[k] = { data: detOuts[k].data as Float32Array };
    }
    const faces = decodeScrfdOutputs(views, meta, 0.5, 0.4);
    detTensor.dispose();
    Object.values(detOuts).forEach((t) => t.dispose());

    expect(faces.length).toBeGreaterThanOrEqual(1);
    const jsFace = faces[0];
    const boxIou = iouBox(jsFace.box, {
      x1: fixture.pyBox[0],
      y1: fixture.pyBox[1],
      x2: fixture.pyBox[2],
      y2: fixture.pyBox[3],
      score: fixture.pyBox[4],
    });
    expect(boxIou).toBeGreaterThanOrEqual(0.95);

    // 2. Verify Quality & Pose geometry
    const quality = evaluateFaceQuality(rgba, fixture.width, fixture.height, jsFace.box, jsFace.landmarks);
    expect(quality.blurVariance).toBeGreaterThan(10);
    expect(['center', 'left', 'right', 'up', 'down']).toContain(quality.pose);

    // 3. Verify JS Umeyama transform + w600k_mbf embedding parity >= 0.995
    const M = estimateSimilarityTransform(jsFace.landmarks);
    expect(M).toHaveLength(6);

    const cropChw = warpAffineToArcFaceCHW(rgba, fixture.width, fixture.height, jsFace.landmarks);
    const recTensor = new ort.Tensor('float32', cropChw, [1, 3, 112, 112]);
    const recOuts = await recSession.run({ 'input.1': recTensor });
    const jsEmb = l2Normalize(recOuts['516'].data as Float32Array);
    recTensor.dispose();
    Object.values(recOuts).forEach((t) => t.dispose());

    const parity = cosineSimilarity(jsEmb, fixture.pyEmbedding);
    expect(parity).toBeGreaterThanOrEqual(0.995);

    // 4. Stress-check YOLO11n inference & cleanup without errors
    const yoloModelPath = path.resolve(__dirname, '../public/models/yolo11n.onnx');
    const yoloSession = await ort.InferenceSession.create(yoloModelPath, { executionProviders: ['wasm'], logSeverityLevel: 3 });
    const yoloIn = prepareYoloInput(rgba, fixture.width, fixture.height);
    const yTensor = new ort.Tensor('float32', yoloIn.tensorData, [1, 3, VISION_CONFIG.yoloInputSize, VISION_CONFIG.yoloInputSize]);
    const yOuts = await yoloSession.run({ images: yTensor });
    const yBoxes = decodeYoloPersons(yOuts['output0'].data as Float32Array, yOuts['output0'].dims[2] ?? 3549, yoloIn.meta, 0.25, 0.45);
    yTensor.dispose();
    Object.values(yOuts).forEach((t) => t.dispose());
    expect(Array.isArray(yBoxes)).toBe(true);
    console.info('[Parity Verified]', { boxIou: Number(boxIou.toFixed(4)), cosineParity: Number(parity.toFixed(6)), blurVariance: quality.blurVariance, pose: quality.pose, yoloPersons: yBoxes.length });
  }, 30_000);
});
