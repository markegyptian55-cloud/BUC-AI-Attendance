import { Point2D } from './config';

export interface VirtualLineConfig {
  p1: Point2D;
  p2: Point2D;
  entryVector?: Point2D;
}

export interface CrossingSignal {
  trackId: number;
  direction: 'entry' | 'exit';
  timestampMs: number;
}

/**
 * 2D vector cross-product signed distance D = (p2 - p1) x (p - p1).
 */
export function signedLineDistance(line: VirtualLineConfig, p: Point2D): number {
  return (
    (line.p2.x - line.p1.x) * (p.y - line.p1.y) -
    (line.p2.y - line.p1.y) * (p.x - line.p1.x)
  );
}

/**
 * Evaluates whether a track crossed from one side of the virtual line to the other
 * between prevPos and currPos, returning 'entry' or 'exit'.
 * Handles exact boundary landings (`dCurr === 0`) cleanly so crossings aren't dropped.
 */
export function detectLineCrossing(
  line: VirtualLineConfig,
  prevPos: Point2D,
  currPos: Point2D
): 'entry' | 'exit' | null {
  const dPrev = signedLineDistance(line, prevPos);
  const dCurr = signedLineDistance(line, currPos);

  if (Math.abs(dPrev) < 1e-6) {
    return null;
  }

  // Crossed or landed directly on boundary from one clear half-plane
  const effCurr = Math.abs(dCurr) < 1e-6 ? -Math.sign(dPrev) * 1e-5 : dCurr;
  if (Math.sign(dPrev) === Math.sign(effCurr)) {
    return null;
  }

  const dx = currPos.x - prevPos.x;
  const dy = currPos.y - prevPos.y;
  const lx = line.p2.x - line.p1.x;
  const ly = line.p2.y - line.p1.y;
  const denom = dx * ly - dy * lx;
  if (Math.abs(denom) > 1e-9) {
    const u = ((line.p1.y - prevPos.y) * dx - (line.p1.x - prevPos.x) * dy) / -denom;
    if (u < -0.1 || u > 1.1) {
      return null;
    }
  }

  // Project motion onto normal oriented with entryVector (avoids ambiguity if custom angle)
  let nx = -ly;
  let ny = lx;
  const ref = line.entryVector ?? { x: 0, y: 1 };
  if (nx * ref.x + ny * ref.y < 0) {
    nx = -nx;
    ny = -ny;
  }
  const motionAlongNormal = dx * nx + dy * ny;
  if (Math.abs(motionAlongNormal) < 1e-9) return null;
  return motionAlongNormal > 0 ? 'entry' : 'exit';
}

export class CrossingDebouncer {
  private lastEventByTrack = new Map<string, number>();

  constructor(private readonly cooldownMs = 300_000) {}

  shouldEmit(trackKey: string, direction: 'entry' | 'exit', nowMs: number): boolean {
    if (this.lastEventByTrack.size > 500) {
      for (const [k, ts] of this.lastEventByTrack.entries()) {
        if (nowMs - ts >= this.cooldownMs) {
          this.lastEventByTrack.delete(k);
        }
      }
    }
    const key = `${trackKey}:${direction}`;
    const prev = this.lastEventByTrack.get(key);
    if (prev !== undefined && nowMs - prev < this.cooldownMs) {
      return false;
    }
    this.lastEventByTrack.set(key, nowMs);
    return true;
  }

  /** Clear all per-track cooldown timestamps (e.g., camera location switch or manual re-scan). */
  reset(): void {
    this.lastEventByTrack.clear();
  }
}
