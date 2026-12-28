import { POSES, type PoseName } from './render/poses';
import type { RenderStats, View } from './render/view';
import type { Actor } from './sim/sim-loop';
import type { WorldData } from './world/world-pack';
import { createWorldQuery } from './world/world-query';

/** Hooks for the `e2e` and `offline` jobs, present only with `?e2e=1`. */
export interface TestHooks {
  ready: boolean;
  stats: () => RenderStats;
  probe: () => number[][];
  /** Moves the camera to a CI Pose, draws it and returns what that frame cost. */
  setPose: (name: PoseName) => RenderStats;
  loseContext: () => void;
  restoreContext: () => void;
  /** Counts from the loaded World Pack, and the spawns a player-sized circle cannot stand on. */
  world: () => { buildings: number; spawns: number; blockedSpawns: number };
  /** Where the player is, and whether that spot is inside a wall. */
  player: () => { x: number; z: number; yaw: number; pitch: number; blocked: boolean };
  /** Exactly `steps` sim steps with what is held right now, then one drawn frame. */
  step: (steps: number) => void;
}

declare global {
  interface Window {
    __kgl?: TestHooks;
  }
}

export function installTestHooks(
  view: View,
  world: WorldData,
  walk: { player: Actor; step: (steps: number) => void },
) {
  if (!new URLSearchParams(location.search).has('e2e')) return;
  const query = createWorldQuery(world);
  window.__kgl = {
    ready: true,
    stats: view.stats,
    probe: view.probe,
    setPose: (name) => {
      view.setPose(POSES[name]);
      view.render();
      return view.stats();
    },
    loseContext: view.loseContext,
    restoreContext: view.restoreContext,
    world: () => ({
      buildings: world.buildings.length,
      spawns: world.spawns.length,
      blockedSpawns: world.spawns.filter(({ x, z }) => query.isBlocked(x, z, 0.5)).length,
    }),
    player: () => {
      const { x, z, yaw, pitch } = walk.player;
      // A touch under the player's own radius, which resting against a wall may use up.
      return { x, z, yaw, pitch, blocked: query.isBlocked(x, z, 0.35) };
    },
    step: walk.step,
  };
}
