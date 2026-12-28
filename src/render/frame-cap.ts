/** Vsync timestamps jitter by a millisecond or so; a frame this early still counts. */
const SLACK_MS = 2;

/** Frame Cap: returns true when the frame at `now` should be drawn. 90/120 Hz screens skip frames. */
export function createFrameCap(fps = 60): (now: number) => boolean {
  const step = 1000 / fps;
  let due: number | undefined;
  return (now) => {
    due ??= now;
    if (now < due - SLACK_MS) return false;
    // Never bank missed frames: after a stall, restart from now instead of bursting.
    due = now - due > step ? now + step : due + step;
    return true;
  };
}
