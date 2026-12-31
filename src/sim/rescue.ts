/**
 * The Rescue story: DeDee is held in the lockup of the Tamu Township Police Station. The player and two of
 * the others breach the compound, hold OPEN CELL to free her, and escort her to the Extraction Zone as
 * reinforcements come down the road. She must not bleed out.
 */
import {
  CAPTIVE,
  CELL_DOOR,
  CELL_EXIT,
  CELL_REACH,
  EXTRACTION,
  GUARDS,
  inYard,
  PIECES,
  REINFORCEMENTS,
  ROAD,
  SUPPLIES,
  YAW_IN,
} from '../world/tamu-police-compound.ts';
import type { Field, Mission, MissionStatus } from './combat.ts';
import type { Cover } from './cover.ts';
import { arrivalKind, garrisonKind } from './outpost.ts';
import type { Actor } from './sim-loop.ts';
import { captiveOf } from './squad.ts';
import { LEVELS, MEDKIT, type Difficulty, type Level } from './weapons.ts';

/** Seconds OPEN CELL is held to open the door. */
export const CELL_SECONDS = 3;
/** Seconds DeDee lasts while DOWN, on every difficulty. */
export const DEDEE_BLEED = 15;
/** Seconds from the cell opening to the first reinforcements. */
const FIRST_ARRIVAL = 2;
/** Once the player waits in the Extraction Zone, DeDee closes in from this near. */
const CLOSE_IN = 14;

interface Plan {
  guards: number;
  reinforcements: number;
  alive: number;
  volley: number;
  batch: number;
  every: number;
  strength: number;
  drops: number;
  supplies: number;
  medkits: number;
}

export const RESCUE_PLANS: Record<Difficulty, Plan> = {
  easy: { guards: 12, reinforcements: 10, alive: 16, volley: 3, batch: 2, every: 6, strength: 0.75, drops: 0.6, supplies: 4, medkits: 1 },
  normal: { guards: 14, reinforcements: 12, alive: 17, volley: 4, batch: 2, every: 5, strength: 1, drops: 0.45, supplies: 3, medkits: 0 },
  hard: { guards: 16, reinforcements: 14, alive: 18, volley: 5, batch: 3, every: 4.5, strength: 1.25, drops: 0.32, supplies: 2, medkits: -1 },
};

/** The compound's cover, placed among the town's. */
export const rescueCover = (): Cover[] => PIECES.map(({ kind, x, z, turn }) => ({ kind, x, z, turn }));

const inZone = (at: { x: number; z: number }) =>
  Math.hypot(at.x - EXTRACTION.x, at.z - EXTRACTION.z) < EXTRACTION.radius;

/** `openCell` opens or shuts the cell door's collision. */
export function createRescue(difficulty: Difficulty, openCell: (open: boolean) => void): Mission {
  const plan = RESCUE_PLANS[difficulty];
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
    story: 'rescue',
    phase: 'breach',
    x: CELL_DOOR.x,
    z: CELL_DOOR.z,
    progress: 0,
    contested: false,
    holding: false,
    seconds: 0,
    captive: captiveOf('dedee', CAPTIVE),
  };
  let arrived = 0;
  let wait = 0;

  function free(field: Field, player: Actor) {
    openCell(true);
    status.captive = null;
    status.holding = false;
    status.phase = 'escort';
    status.x = EXTRACTION.x;
    status.z = EXTRACTION.z;
    // Those who bled out are fit to fight again, and DeDee walks out to join them.
    field.rejoin(player);
    field.join('dedee', player, { at: CAPTIVE, way: CELL_EXIT, bleed: DEDEE_BLEED });
    field.announce(4);
    wait = FIRST_ARRIVAL;
  }

  function reinforce(field: Field, dt: number) {
    if (arrived >= plan.reinforcements || (wait -= dt) > 0) return;
    wait = plan.every;
    for (let k = 0; k < plan.batch && arrived < plan.reinforcements; k++) {
      const from = ROAD[arrived % ROAD.length];
      const post = REINFORCEMENTS[arrived % REINFORCEMENTS.length];
      if (!field.enlist(from.x, from.z, arrivalKind(arrived), post, YAW_IN)) break;
      arrived++;
    }
  }

  return {
    level,
    status,
    trail: true,
    begin(field) {
      arrived = 0;
      wait = 0;
      openCell(false);
      field.tally.total = plan.guards + plan.reinforcements;
      field.tally.medkits = MEDKIT.carried + plan.medkits;
      for (let i = 0; i < plan.guards; i++) {
        const post = GUARDS[i];
        field.enlist(post.x, post.z, garrisonKind(i, difficulty === 'hard'), post, YAW_IN + Math.PI);
      }
      for (let i = 0; i < plan.supplies; i++) field.supply(SUPPLIES[i].kind, SUPPLIES[i].x, SUPPLIES[i].z);
    },
    step(field, player, dt, use) {
      status.seconds += dt;
      if (status.phase !== 'escort') {
        if (status.phase === 'breach' && inYard(player.x, player.z)) {
          status.phase = 'unlock';
          field.announce(3);
        }
        status.holding = Math.hypot(player.x - CELL_DOOR.x, player.z - CELL_DOOR.z) < CELL_REACH;
        status.progress = status.holding && use ? Math.min(1, status.progress + dt / CELL_SECONDS) : 0;
        if (status.progress >= 1) free(field, player);
        return;
      }
      reinforce(field, dt);
      if (!inZone(player)) return;
      for (const mate of field.squad) {
        if (!mate.active || mate.id !== 'dedee' || mate.down || mate.lost) continue;
        if (inZone(mate)) return field.win();
        const near = Math.hypot(mate.x - player.x, mate.z - player.z) < CLOSE_IN;
        if (mate.leg >= mate.way.length && near && !field.barred(mate.x, mate.z, EXTRACTION.x, EXTRACTION.z)) {
          mate.way = [EXTRACTION];
          mate.leg = 0;
        }
      }
    },
    bledOut(field, id) {
      if (id === 'dedee') field.lose();
    },
  };
}
