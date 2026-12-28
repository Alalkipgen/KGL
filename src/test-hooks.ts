import type { RenderStats, View } from './render/view';

/** Hooks for the `e2e` and `offline` jobs, present only with `?e2e=1`. */
export interface TestHooks {
  ready: boolean;
  stats: () => RenderStats;
  probe: () => number[][];
  loseContext: () => void;
  restoreContext: () => void;
}

declare global {
  interface Window {
    __kgl?: TestHooks;
  }
}

export function installTestHooks(view: View) {
  if (!new URLSearchParams(location.search).has('e2e')) return;
  window.__kgl = {
    ready: true,
    stats: view.stats,
    probe: view.probe,
    loseContext: view.loseContext,
    restoreContext: view.restoreContext,
  };
}
