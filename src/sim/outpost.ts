/**
 * The Outpost story: a garrison holds the South Checkpoint, reinforcements come down the highway once the
 * gate is breached, and the fight is won by holding the Capture Ring round the flagpole. It plays in place of
 * the waves, through the Field that Combat hands it.
 */
import {
  ASSAULT,
  CAPTURE_RADIUS,
  FLAG,
  GARRISON,
  GATE,
  GATE_V,
  HUB,
  inYard,
  localV,
  NORTH_ROAD,
  PIECES,
  REINFORCEMENTS,
  SUPPLIES,
  YAW_SOUTH,
} from '../world/tamu-outpost.ts';
import type { Field, Mission, MissionStatus } from './combat.ts';
import type { Cover } from './cover.ts';
import type { Actor } from './sim-loop.ts';
import { LEVELS, MEDKIT, type Difficulty, type Level } from './weapons.ts';

/** Seconds of holding the Capture Ring that take the flag. */
export const CAPTURE_SECONDS = 22;
/** With this few enemies left once every reinforcement has come, the flag can be taken. */
const MOPPED_UP = 5;
/** A taken flag wins once no enemy stands this close to it. */
const RING_CLEAR = CAPTURE_RADIUS * 2;
/** Seconds from the breach to the first reinforcements. */
const FIRST_ARRIVAL = 2;

interface Plan {
  garrison: number;
  reinforcements: number;
  /** Most enemies alive at once, under the game's cap. */
  alive: number;
  /** As many as this fire at once: a whole garrison would cut the Squad down in the open. */
  volley: number;
  /** Reinforcements come `batch` at a time, this many seconds apart. */
  batch: number;
  every: number;
  /** Enemy health and aim against Normal's. */
  strength: number;
  /** The chance a fallen enemy drops something, supplies in the yard, and medkits more than usual. */
  drops: number;
  supplies: number;
  medkits: number;
}

export const OUTPOST_PLANS: Record<Difficulty, Plan> = {
  easy: { garrison: 14, reinforcements: 11, alive: 16, volley: 3, batch: 2, every: 6, strength: 0.75, drops: 0.6, supplies: 4, medkits: 1 },
  normal: { garrison: 15, reinforcements: 12, alive: 17, volley: 4, batch: 2, every: 4.5, strength: 1, drops: 0.45, supplies: 3, medkits: 0 },
  hard: { garrison: 16, reinforcements: 14, alive: 18, volley: 5, batch: 3, every: 4, strength: 1.25, drops: 0.32, supplies: 2, medkits: -1 },
};

/** The kinds of the garrison and of the reinforcements, by their order: mostly riflemen. */
export const garrisonKind = (i: number, hard: boolean) => (i === 0 ? 2 : i === 7 && hard ? 3 : i % 5 === 3 ? 1 : 0);
export const arrivalKind = (i: number) => (i % 7 === 5 ? 2 : i % 4 === 2 ? 1 : 0);

/** The compound's cover, placed among the town's. */
export const outpostCover = (): Cover[] => PIECES.map(({ kind, x, z, turn }) => ({ kind, x, z, turn }));

export function createOutpost(difficulty: Difficulty): Mission {
  const plan = OUTPOST_PLANS[difficulty];
  const level: Level = {
    ...LEVELS[difficulty],
    alive: plan.alive,
    health: LEVELS.normal.health * plan.strength,
    accuracy: LEVELS.normal.accuracy * plan.strength,
    raidFrom: Infinity,
    drops: plan.drops,
    volley: plan.volley,
  };
  const status: MissionStatus = {
    story: 'outpost',
    phase: 'breach',
    x: GATE.x,
    z: GATE.z,
    progress: 0,
    contested: false,
    holding: false,
    seconds: 0,
  };
  let arrived = 0;
  let wait = 0;

  function advance(field: Field, player: Actor) {
    status.phase = status.phase === 'breach' ? 'hold' : 'capture';
    const at = status.phase === 'hold' ? HUB : FLAG;
    status.x = at.x;
    status.z = at.z;
    // Those who bled out are fit to fight again.
    field.rejoin(player);
    field.announce(status.phase === 'hold' ? 1 : 2);
  }

  /** Once the flag can be taken, what is left of the enemy comes to take it back. */
  function converge(field: Field) {
    let n = 0;
    for (const bot of field.bots) {
      if (!bot.alive) continue;
      const to = ASSAULT[n++ % ASSAULT.length];
      field.redirect(bot, to, field.barred(bot.x, bot.z, to.x, to.z) ? HUB : null);
    }
  }

  /** Whether any enemy stands within `reach` of the flagpole. */
  function enemyWithin(field: Field, reach: number) {
    for (let i = 0; i < field.bots.length; i++) {
      const bot = field.bots[i];
      if (bot.alive && Math.hypot(bot.x - FLAG.x, bot.z - FLAG.z) < reach) return true;
    }
    return false;
  }

  return {
    level,
    status,
    begin(field) {
      arrived = 0;
      wait = FIRST_ARRIVAL;
      field.tally.total = plan.garrison + plan.reinforcements;
      field.tally.medkits = MEDKIT.carried + plan.medkits;
      for (let i = 0; i < plan.garrison; i++) {
        const post = GARRISON[i];
        field.enlist(post.x, post.z, garrisonKind(i, difficulty === 'hard'), post, YAW_SOUTH);
      }
      for (let i = 0; i < plan.supplies; i++) field.supply(SUPPLIES[i].kind, SUPPLIES[i].x, SUPPLIES[i].z);
    },
    step(field, player, dt) {
      status.seconds += dt;
      const alive = field.alive();
      if (status.phase === 'breach') {
        const through = inYard(player.x, player.z) && localV(player.x, player.z) < GATE_V - 0.5;
        if (through || !alive) advance(field, player);
        return;
      }
      if (arrived < plan.reinforcements) {
        wait -= dt;
        if (wait <= 0) {
          wait = plan.every;
          for (let k = 0; k < plan.batch && arrived < plan.reinforcements; k++) {
            if (field.alive() >= plan.alive) break;
            const from = NORTH_ROAD[arrived % NORTH_ROAD.length];
            const post = REINFORCEMENTS[arrived % REINFORCEMENTS.length];
            if (!field.enlist(from.x, from.z, arrivalKind(arrived), post, YAW_SOUTH)) break;
            arrived++;
          }
        }
      }
      if (status.phase === 'hold') {
        if (arrived >= plan.reinforcements && alive <= MOPPED_UP) {
          advance(field, player);
          converge(field);
        }
        return;
      }
      status.holding = Math.hypot(player.x - FLAG.x, player.z - FLAG.z) < CAPTURE_RADIUS;
      status.contested = enemyWithin(field, CAPTURE_RADIUS);
      if (status.holding && !status.contested && status.progress < 1) {
        status.progress = Math.min(1, status.progress + dt / CAPTURE_SECONDS);
      }
      if (status.progress >= 1 && !enemyWithin(field, RING_CLEAR)) field.win();
    },
  };
}