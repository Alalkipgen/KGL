const WINDOW = 600; // the last ten seconds at 60 fps

/** Frame times for the Debug HUD: percentiles over a rolling window, long frames since start. */
export class FrameStats {
  private readonly times = new Float32Array(WINDOW);
  private size = 0;
  private next = 0;
  longFrames = 0;

  add(ms: number) {
    this.times[this.next] = ms;
    this.next = (this.next + 1) % WINDOW;
    this.size = Math.min(this.size + 1, WINDOW);
    if (ms > 50) this.longFrames++;
  }

  summary() {
    const sorted = this.times.slice(0, this.size).sort();
    const at = (p: number) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
    const mean = sorted.reduce((sum, ms) => sum + ms, 0) / (sorted.length || 1);
    return { fps: mean ? 1000 / mean : 0, p50: at(50), p95: at(95), p99: at(99) };
  }
}
