import type { RenderStats, View } from './render/view';
import type { WorldData } from './world/world-pack';
import { createWorldQuery } from './world/world-query';

/** Hooks for the `e2e` and `offline` jobs, present only with `?e2e=1`. */
export interface TestHooks {
  ready: boolean;
  stats: () => RenderStats;
  probe: () => number[][];
  loseContext: () => void;
  restoreContext: () => void;
  /** Counts from the loaded World Pack, and the spawns a player-sized circle cannot stand on. */
  world: () => { buildings: number; spawns: number; blockedSpawns: number };
}

declare global {
  interface Window {
    __kgl?: TestHooks;
  }
}

export function installTestHooks(view: View, world: WorldData) {
  if (!new URLSearchParams(location.search).has('e2e')) return;
  window.__kgl = {
    ready: true,
    stats: view.stats,
    probe: view.probe,
    loseContext: view.loseContext,
    restoreContext: view.restoreContext,
    world: () => {
      const query = createWorldQuery(world);
      return {
        buildings: world.buildings.length,
        spawns: world.spawns.length,
        blockedSpawns: world.spawns.filter(({ x, z }) => query.isBlocked(x, z, 0.5)).length,
      };
    },
  };
}
