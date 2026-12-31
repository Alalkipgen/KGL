import { createFrameCap } from './frame-cap';

/** requestAnimationFrame loop behind a Frame Cap of `fps`; `frame` gets the ms since the last drawn frame. */
export function createLoop(frame: (elapsedMs: number) => void, fps = 60) {
  const shouldDraw = createFrameCap(fps);
  let request = 0;
  let last: number | undefined;
  const tick = (now: number) => {
    request = requestAnimationFrame(tick);
    if (!shouldDraw(now)) return;
    const elapsed = last === undefined ? 0 : now - last;
    last = now;
    frame(elapsed);
  };
  return {
    start() {
      if (request) return;
      last = undefined;
      request = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(request);
      request = 0;
    },
  };
}
