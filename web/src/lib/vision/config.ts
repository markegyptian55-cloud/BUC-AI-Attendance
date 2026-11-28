export const VISION_CONFIG = {
  modelVersion: 'buffalo_sc_mbf_v1',
  models: {
    detector: '/models/det_500m.onnx',
    embedder: '/models/w600k_mbf.onnx',
    bodyTracker: '/models/yolo11n.onnx',
  },
  detectorInputSize: 320,
  detectorMean: 127.5,
  detectorStd: 128.0,
  embedderInputSize: 112,
  embedderMean: 127.5,
  embedderStd: 127.5,
  yoloInputSize: 416,
  frontThreshold: 0.60,
  sideThreshold: 0.55,
  uncertainFloor: 0.50,
  crossPoseConsistencyFloor: 0.40,
  minFaceBoxPx: 65,
  minBlurVariance: 10,
  minLuma: 35,
  maxLuma: 228,
} as const;

export type PoseLabel = 'center' | 'left' | 'right' | 'up' | 'down' | 'id_card';

export interface Point2D {
  x: number;
  y: number;
}

export interface BBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  score: number;
}

export interface DetectedFace {
  box: BBox;
  landmarks: [Point2D, Point2D, Point2D, Point2D, Point2D]; // L-eye, R-eye, nose, L-mouth, R-mouth
}
