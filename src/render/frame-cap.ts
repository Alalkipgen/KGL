/** Vsync timestamps jitter by a millisecond or so; a frame this early still counts. */
const SLACK_MS = 2;
/** A gap this long is a stall or a hidden page, not a vsync. */
const STALL_MS = 100;
/** Vsync gaps kept to tell the screen's refresh rate, and how often it is worked out again. */
const SAMPLES = 30;
const EVERY = 8;
/** A screen a touch faster than the cap still draws every vsync. */
const TOLERANCE = 1.05;

/**
 * Frame Cap: returns true when the frame at `now` should be drawn. It draws every n-th vsync, the fewest
 * that keep at or under `fps`, so frames come evenly: a 90 Hz screen draws 45 a second rather than
 * alternating one and two vsyncs, and a 120 Hz one draws 60.
 */
export function createFrameCap(fps = 60): (now: number) => boolean {
  const gaps: number[] = [];
  let next = 0;
  let seen: number | undefined;
  let drawn: number | undefined;
  /** Least time since the last drawn frame: half a vsync under the n-th, once the screen is known. */
  let wait = 1000 / fps - SLACK_MS;

  /** The vsync gap is the mean of the shortest gaps, leaving out those of frames that ran late. */
  function measure() {
    const sorted = [...gaps].sort((a, b) => a - b);
    const low = sorted[Math.floor(sorted.length * 0.2)];
    let sum = 0;
    let used = 0;
    while (used < sorted.length && sorted[used] < low * 1.5) sum += sorted[used++];
    const vsync = sum / used;
    wait = (Math.max(1, Math.ceil(1000 / vsync / (fps * TOLERANCE))) - 0.5) * vsync;
  }

  return (now) => {
    const gap = seen === undefined ? STALL_MS : now - seen;
    seen = now;
    if (gap > 0 && gap < STALL_MS) {
      gaps[next] = gap;
      next = (next + 1) % SAMPLES;
      if (next % EVERY === 0) measure();
    }
    if (drawn !== undefined && now - drawn < wait) return false;
    drawn = now;
    return true;
  };
}
