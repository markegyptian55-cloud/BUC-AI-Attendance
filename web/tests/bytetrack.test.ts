import { describe, expect, it } from 'vitest';
import { ByteTracker } from '../src/lib/vision/bytetrack';
import { CrossingDebouncer, detectLineCrossing, signedLineDistance } from '../src/lib/vision/lineCrossing';

describe('ByteTracker & 2D Virtual Line Crossing', () => {
  it('maintains track ID through brief occlusion via low-conf Stage 2 recovery', () => {
    const tracker = new ByteTracker({ minHits: 2, maxTimeLost: 10 });

    // Frame 1-2: clear high-confidence walk toward gate
    tracker.update([{ x1: 100, y1: 100, x2: 180, y2: 300, score: 0.85 }]);
    let active = tracker.update([{ x1: 105, y1: 115, x2: 185, y2: 315, score: 0.88 }]);
    expect(active).toHaveLength(1);
    const id = active[0].trackId;

    // Frame 3: partial occlusion drops detector confidence to 0.31 (< highThresh 0.55, > lowThresh 0.25)
    active = tracker.update([{ x1: 112, y1: 130, x2: 192, y2: 330, score: 0.31 }]);
    expect(active).toHaveLength(1);
    expect(active[0].trackId).toBe(id);

    // Frame 4: un-occluded recovery keeps exact same track ID
    active = tracker.update([{ x1: 118, y1: 145, x2: 198, y2: 345, score: 0.91 }]);
    expect(active).toHaveLength(1);
    expect(active[0].trackId).toBe(id);
  });

  it('computes 2D cross product distance and distinguishes entry vs exit crossings', () => {
    const line = {
      p1: { x: 0.1, y: 0.5 },
      p2: { x: 0.9, y: 0.5 },
      entryVector: { x: 0, y: 1 }, // moving downward (+y) enters campus/room
    };

    expect(signedLineDistance(line, { x: 0.5, y: 0.3 })).toBeLessThan(0);
    expect(signedLineDistance(line, { x: 0.5, y: 0.7 })).toBeGreaterThan(0);

    expect(detectLineCrossing(line, { x: 0.5, y: 0.4 }, { x: 0.5, y: 0.6 })).toBe('entry');
    expect(detectLineCrossing(line, { x: 0.5, y: 0.6 }, { x: 0.5, y: 0.4 })).toBe('exit');
    expect(detectLineCrossing(line, { x: 0.5, y: 0.4 }, { x: 0.5, y: 0.5 })).toBe('entry');
    expect(detectLineCrossing(line, { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.4 })).toBeNull();
  });

  it('enforces 300-second debounce window per track and direction', () => {
    const debouncer = new CrossingDebouncer(300_000);
    expect(debouncer.shouldEmit('stu-1', 'entry', 1_000_000)).toBe(true);
    expect(debouncer.shouldEmit('stu-1', 'entry', 1_050_000)).toBe(false);
    // Reverse exit direction is allowed
    expect(debouncer.shouldEmit('stu-1', 'exit', 1_055_000)).toBe(true);
    // Same direction after 301s allowed
    expect(debouncer.shouldEmit('stu-1', 'entry', 1_301_000)).toBe(true);
  });
});
