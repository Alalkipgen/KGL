import { el } from './dom';
import type { FrameStats } from './frame-stats';

interface Drawn {
  calls: number;
  triangles: number;
  width: number;
  height: number;
  pixelRatio: number;
}

/** Keeps the last five errors in memory for the Debug HUD. */
export function collectErrors(): string[] {
  const errors: string[] = [];
  const keep = (message: string) => {
    errors.push(message);
    if (errors.length > 5) errors.shift();
  };
  window.addEventListener('error', (event) => keep(event.message));
  window.addEventListener('unhandledrejection', (event) => keep(String(event.reason)));
  return errors;
}

/** Debug HUD (`?debug=1`), refreshed at 4 Hz with textContent only. */
export function showDebugHud(
  root: HTMLElement,
  source: {
    frames: FrameStats;
    drawn: () => Drawn;
    gpu: string;
    errors: string[];
    /** Where the player stands, once the World Pack has loaded. */
    at: () => string | undefined;
    /** Undefined until the World Pack has loaded. */
    world: () => { buildings: unknown[]; spawns: unknown[] } | undefined;
    /** The Look Probe line, once the World Pack has loaded. */
    look: () => string | undefined;
  },
) {
  const panel = el('pre', { class: 'debug-hud' });
  // The Look Probe names what is under this dot.
  root.append(el('div', { class: 'crosshair' }), panel);
  setInterval(() => {
    const { fps, p50, p95, p99 } = source.frames.summary();
    const d = source.drawn();
    const world = source.world();
    panel.textContent = [
      `build ${__APP_COMMIT__}`,
      `fps ${fps.toFixed(0)}`,
      `frame p50 ${p50.toFixed(1)}  p95 ${p95.toFixed(1)}  p99 ${p99.toFixed(1)} ms`,
      `long frames >50 ms: ${source.frames.longFrames}`,
      `draw calls ${d.calls}  triangles ${d.triangles}`,
      `render ${d.width}×${d.height} @ ${d.pixelRatio.toFixed(2)}`,
      `GPU ${source.gpu}`,
      world ? `map ${world.buildings.length} buildings, ${world.spawns.length} spawns` : 'no map',
      source.at() ?? 'at —',
      source.look() ?? 'look: —',
      ...source.errors,
    ].join('\n');
  }, 250);
}
