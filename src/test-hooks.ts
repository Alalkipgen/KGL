import type { GraphicsMode } from './render/graphics-mode';
import { POSES, type Pose, type PoseName } from './render/poses';
import type { RenderStats, View } from './render/view';
import type { Combat } from './sim/combat';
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
  /** The Graphics Mode that is drawing. */
  graphics: () => GraphicsMode;
  /** Stands the player on a CI Pose's spot, draws the third-person view and returns what it cost. */
  stand: (name: PoseName) => RenderStats;
  loseContext: () => void;
  restoreContext: () => void;
  /** Counts from the loaded World Pack, and the spawns a player-sized circle cannot stand on. */
  world: () => { buildings: number; spawns: number; blockedSpawns: number };
  /** Where the player is, and whether that spot is inside a wall. */
  player: () => { x: number; z: number; yaw: number; pitch: number; eye: number; blocked: boolean };
  /** Exactly `steps` sim steps with what is held right now, then one drawn frame. */
  step: (steps: number) => void;
  /** Turns the player to a Bot and draws the view; returns its distance in metres, or null without one. */
  face: () => number | null;
  /** The battle, as far as tests need it. */
  battle: () => {
    status: string;
    wave: number;
    health: number;
    weapon: number;
    ammo: number;
    alive: number;
    botsLeft: number;
    /** The nearest living Bot's bearing from straight ahead, radians, and metres away. */
    nearest: { turn: number; away: number } | null;
    /** The camera is behind the player. */
    third: boolean;
    /** The Squad, where each is and how far from the player. */
    squad: { id: string; health: number; down: boolean; lost: boolean; x: number; z: number; away: number }[];
    revives: number;
    /** The story being fought, or null in the waves. */
    mission: { phase: string; progress: number } | null;
  };
  /** Stands the player at (x, z), facing `yaw`; 0 faces North. */
  warp: (x: number, z: number, yaw?: number) => void;
  /** Every enemy in the battle falls at once. */
  defeat: () => void;
  /** Puts the squadmate in place `i` DOWN and stands the player beside it, or leaves the player be. */
  downMate: (i: number, beside: boolean) => void;
}

declare global {
  interface Window {
    __kgl?: TestHooks;
  }
}

export function installTestHooks(
  view: View,
  world: WorldData,
  walk: {
    player: Actor;
    step: (steps: number) => void;
    combat: () => Combat;
    hideFigure: () => void;
    graphics: () => GraphicsMode;
    stand: (pose: Pose) => void;
  },
) {
  if (!new URLSearchParams(location.search).has('e2e')) return;
  const query = createWorldQuery(world);
  window.__kgl = {
    ready: true,
    stats: view.stats,
    probe: view.probe,
    graphics: walk.graphics,
    stand: (name) => {
      walk.stand(POSES[name]);
      return view.stats();
    },
    setPose: (name) => {
      walk.hideFigure();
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
      const { x, z, yaw, pitch, eye } = walk.player;
      // A touch under the player's own radius, which resting against a wall may use up.
      return { x, z, yaw, pitch, eye, blocked: query.isBlocked(x, z, 0.35) };
    },
    step: walk.step,
    face: () => {
      const { bots } = walk.combat();
      const { x, z } = walk.player;
      const away = (bot: { x: number; z: number }) => Math.hypot(bot.x - x, bot.z - z);
      // One that sees the player is in plain view; else the nearest.
      const best = bots
        .filter((bot) => bot.alive)
        .sort((a, b) => Number(b.visible) - Number(a.visible) || away(a) - away(b))[0];
      if (!best) return null;
      walk.stand({ x, y: 0, z, yaw: Math.atan2(x - best.x, z - best.z), pitch: 0 });
      return away(best);
    },
    battle: () => {
      const combat = walk.combat();
      const { state, bots } = combat;
      const { x, z, yaw } = walk.player;
      let nearest: { turn: number; away: number } | null = null;
      for (const bot of bots) {
        if (!bot.alive) continue;
        const away = Math.hypot(bot.x - x, bot.z - z);
        if (nearest && away >= nearest.away) continue;
        const wide = Math.atan2(x - bot.x, z - bot.z) - yaw;
        nearest = { away, turn: Math.atan2(Math.sin(wide), Math.cos(wide)) };
      }
      return {
        status: state.status,
        wave: state.wave,
        health: state.health,
        weapon: state.weapon,
        ammo: state.ammo[state.weapon],
        alive: bots.filter((b) => b.alive).length,
        botsLeft: combat.botsLeft(),
        nearest,
        third: state.third,
        squad: combat.squad
          .filter((mate) => mate.active)
          .map(({ id, health, down, lost, x: mx, z: mz }) => ({
            id,
            health,
            down,
            lost,
            x: mx,
            z: mz,
            away: Math.hypot(mx - x, mz - z),
          })),
        revives: state.revives,
        mission: combat.mission && { phase: combat.mission.phase, progress: combat.mission.progress },
      };
    },
    warp: (x, z, yaw = 0) => walk.stand({ x, y: 0, z, yaw, pitch: 0 }),
    defeat: () => {
      for (const bot of walk.combat().bots) bot.alive = false;
    },
    downMate: (i, beside) => {
      const combat = walk.combat();
      combat.damageSquadmate(i, 1000);
      if (!beside) return;
      const mate = combat.squad[i];
      for (let k = 0; k < 8; k++) {
        const x = mate.x + Math.cos((k / 4) * Math.PI) * 1.5;
        const z = mate.z + Math.sin((k / 4) * Math.PI) * 1.5;
        if (query.isBlocked(x, z, 0.5)) continue;
        walk.stand({ x, y: 0, z, yaw: Math.atan2(x - mate.x, z - mate.z), pitch: 0 });
        return;
      }
    },
  };
}
