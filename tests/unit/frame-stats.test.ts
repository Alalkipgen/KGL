import { describe, expect, it } from 'vitest';
import { FrameStats } from '../../src/ui/frame-stats';

describe('Debug HUD frame times', () => {
  it('reports percentiles, fps and long frames', () => {
    const stats = new FrameStats();
    for (let i = 0; i < 99; i++) stats.add(16);
    stats.add(120);
    const { p50, p95, p99, fps } = stats.summary();
    expect([p50, p95, p99]).toEqual([16, 16, 16]);
    expect(fps).toBeCloseTo(1000 / 17.04, 5);
    expect(stats.longFrames).toBe(1);
  });

  it('keeps only the latest ten seconds', () => {
    const stats = new FrameStats();
    for (let i = 0; i < 600; i++) stats.add(40);
    for (let i = 0; i < 600; i++) stats.add(16);
    expect(stats.summary().p99).toBe(16);
  });

  it('is zero before the first frame', () => {
    expect(new FrameStats().summary()).toEqual({ fps: 0, p50: 0, p95: 0, p99: 0 });
  });
});
