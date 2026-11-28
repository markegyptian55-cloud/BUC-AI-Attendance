import { BBox, Point2D } from './config';
import { iouBox } from './scrfd';

export interface ActiveTrack {
  trackId: number;
  box: BBox;
  center: Point2D;
  prevCenter: Point2D;
  hits: number;
  age: number;
  timeSinceUpdate: number;
  vx: number;
  vy: number;
}

export interface ByteTrackConfig {
  highThresh: number;
  lowThresh: number;
  iouThresh: number;
  maxTimeLost: number;
  minHits: number;
}

const DEFAULT_CONFIG: ByteTrackConfig = {
  highThresh: 0.55,
  lowThresh: 0.25,
  iouThresh: 0.25,
  maxTimeLost: 15,
  minHits: 2,
};

function boxCenter(box: BBox): Point2D {
  return { x: (box.x1 + box.x2) * 0.5, y: (box.y1 + box.y2) * 0.5 };
}

function predictBox(t: ActiveTrack): BBox {
  const steps = Math.max(1, t.timeSinceUpdate + 1);
  return {
    x1: t.box.x1 + t.vx * steps,
    y1: t.box.y1 + t.vy * steps,
    x2: t.box.x2 + t.vx * steps,
    y2: t.box.y2 + t.vy * steps,
    score: t.box.score,
  };
}

/**
 * Pure TypeScript two-stage ByteTrack multi-object tracker:
 * Stage 1 matches high-confidence detections; Stage 2 recovers occluded tracks using low-confidence boxes.
 */
export class ByteTracker {
  private nextId = 1;
  private tracks: ActiveTrack[] = [];
  private readonly cfg: ByteTrackConfig;

  constructor(config?: Partial<ByteTrackConfig>) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
  }

  reset(): void {
    this.nextId = 1;
    this.tracks = [];
  }

  update(detections: BBox[]): ActiveTrack[] {
    const highDets: BBox[] = [];
    const lowDets: BBox[] = [];
    for (const det of detections) {
      if (det.score >= this.cfg.highThresh) {
        highDets.push(det);
      } else if (det.score >= this.cfg.lowThresh) {
        lowDets.push(det);
      }
    }

    // Predict next positions
    const predictedBoxes = this.tracks.map(predictBox);
    const matchedTrackIdx = new Set<number>();
    const matchedHighIdx = new Set<number>();

    // Greedy optimal IoU pairing helper
    const pairsStage1: Array<{ tIdx: number; dIdx: number; iou: number }> = [];
    for (let t = 0; t < this.tracks.length; t++) {
      for (let d = 0; d < highDets.length; d++) {
        const iou = iouBox(predictedBoxes[t], highDets[d]);
        if (iou >= this.cfg.iouThresh) {
          pairsStage1.push({ tIdx: t, dIdx: d, iou });
        }
      }
    }
    pairsStage1.sort((a, b) => b.iou - a.iou);
    for (const p of pairsStage1) {
      if (matchedTrackIdx.has(p.tIdx) || matchedHighIdx.has(p.dIdx)) continue;
      this.applyMatch(this.tracks[p.tIdx], highDets[p.dIdx]);
      matchedTrackIdx.add(p.tIdx);
      matchedHighIdx.add(p.dIdx);
    }

    // Stage 2: Associate remaining unmatched tracks with low-confidence detections (occlusion recovery)
    const pairsStage2: Array<{ tIdx: number; dIdx: number; iou: number }> = [];
    const matchedLowIdx = new Set<number>();
    for (let t = 0; t < this.tracks.length; t++) {
      if (matchedTrackIdx.has(t)) continue;
      for (let d = 0; d < lowDets.length; d++) {
        const iou = iouBox(predictedBoxes[t], lowDets[d]);
        if (iou >= this.cfg.iouThresh * 0.85) {
          pairsStage2.push({ tIdx: t, dIdx: d, iou });
        }
      }
    }
    pairsStage2.sort((a, b) => b.iou - a.iou);
    for (const p of pairsStage2) {
      if (matchedTrackIdx.has(p.tIdx) || matchedLowIdx.has(p.dIdx)) continue;
      this.applyMatch(this.tracks[p.tIdx], lowDets[p.dIdx]);
      matchedTrackIdx.add(p.tIdx);
      matchedLowIdx.add(p.dIdx);
    }

    // Advance unmatched tracks & prune expired
    const alive: ActiveTrack[] = [];
    for (let t = 0; t < this.tracks.length; t++) {
      const tr = this.tracks[t];
      if (!matchedTrackIdx.has(t)) {
        tr.timeSinceUpdate += 1;
        tr.age += 1;
      }
      if (tr.timeSinceUpdate <= this.cfg.maxTimeLost) {
        alive.push(tr);
      }
    }

    // Spawn new tracks only from unmatched high-confidence detections
    for (let d = 0; d < highDets.length; d++) {
      if (matchedHighIdx.has(d)) continue;
      const box = highDets[d];
      const c = boxCenter(box);
      alive.push({
        trackId: this.nextId++,
        box,
        center: c,
        prevCenter: c,
        hits: 1,
        age: 1,
        timeSinceUpdate: 0,
        vx: 0,
        vy: 0,
      });
    }

    this.tracks = alive;
    return this.tracks.filter((tr) => tr.timeSinceUpdate === 0 && tr.hits >= this.cfg.minHits);
  }

  private applyMatch(track: ActiveTrack, det: BBox): void {
    const nextC = boxCenter(det);
    track.vx = 0.6 * track.vx + 0.4 * (nextC.x - track.center.x);
    track.vy = 0.6 * track.vy + 0.4 * (nextC.y - track.center.y);
    track.prevCenter = track.center;
    track.center = nextC;
    track.box = det;
    track.hits += 1;
    track.age += 1;
    track.timeSinceUpdate = 0;
  }
}
