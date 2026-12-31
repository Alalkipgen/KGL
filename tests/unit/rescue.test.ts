import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCombat, MAX_BOTS, seeded } from '../../src/sim/combat.ts';
import { placeCover, withCover, type Cover } from '../../src/sim/cover.ts';
import { createIntent } from '../../src/sim/intent.ts';
import { outpostCover } from '../../src/sim/outpost.ts';
import { CELL_SECONDS, createRescue, DEDEE_BLEED, RESCUE_PLANS, rescueCover } from '../../src/sim/rescue.ts';
import { createSim, STEP } from '../../src/sim/sim-loop.ts';
import { squadFor } from '../../src/sim/squad.ts';
import type { Difficulty } from '../../src/sim/weapons.ts';
import { createDoor, withBoxes } from '../../src/world/boxes.ts';
import { outpostBoxes, outpostKeeps, outpostTrunks } from '../../src/world/tamu-outpost.ts';
import {
  CAPTIVE,
  CELL_DOOR,
  CELL_EXIT,
  cellDoor,
  EXTRACTION,
  GATE,
  GUARDS,
  inYard,
  localU,
  localV,
  LOCKUP,
  PIECES,
  policeBoxes,
  policeKeeps,
  policeTrunks,
  REINFORCEMENTS,
  ROAD,
  START,
  STATION,
  SUPPLIES,
  toWorld,
  type Spot,
} from '../../src/world/tamu-police-compound.ts';
import { parseWorldPack } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';

const file = readFileSync(new URL('../../public/packs/world-pack.bin', import.meta.url));
const bare = parseWorldPack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const town = placeCover(bare, createWorldQuery(bare)).filter(
  (c) => !outpostKeeps(c.x, c.z) && !policeKeeps(c.x, c.z),
);
const cover: Cover[] = [...town, ...outpostCover(), ...rescueCover()];
const covered = withCover(bare, cover);
const world = withBoxes(
  covered,
  [cellDoor(), ...policeBoxes(), ...outpostBoxes()],
  [...outpostTrunks(), ...policeTrunks()],
);
const openCell = createDoor(world, covered.rings.length);
const query = createWorldQuery(world);

/** The first blocked spot on the straight walk from `from` to `to`, if any. */
const walkable = (from: Spot, to: Spot, radius = 0.45) => {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  for (let s = 0; s <= length; s += 0.3) {
    const t = length ? s / length : 0;
    const [x, z] = [from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t];
    if (query.isBlocked(x, z, radius)) return { u: localU(x, z).toFixed(1), v: localV(x, z).toFixed(1) };
  }
  return null;
};
const legs = (path: readonly Spot[]) => path.slice(1).map((to, i) => walkable(path[i], to));
const clear = (path: readonly Spot[]) => legs(path).filter(Boolean);
const doorstep = toWorld(LOCKUP.u1 + 1.6, localV(CELL_DOOR.x, CELL_DOOR.z));

describe('police station layout', () => {
  it('stands free of walls wherever someone starts, stands or walks', () => {
    openCell(false);
    const spots = [START, GATE, doorstep, EXTRACTION, CAPTIVE, ...GUARDS, ...REINFORCEMENTS, ...ROAD, ...SUPPLIES];
    const blocked = spots.filter((s) => query.isBlocked(s.x, s.z, 0.45));
    expect(blocked.map((s) => [localU(s.x, s.z).toFixed(1), localV(s.x, s.z).toFixed(1)])).toEqual([]);
  });

  it('keeps the guards and supplies in the yard or just outside the gate', () => {
    for (const post of GUARDS) expect(Math.abs(localU(post.x, post.z))).toBeLessThan(24);
    for (const supply of SUPPLIES) expect(inYard(supply.x, supply.z)).toBe(true);
    expect(inYard(CAPTIVE.x, CAPTIVE.z)).toBe(true);
    expect(inYard(START.x, START.z)).toBe(false);
    expect(inYard(EXTRACTION.x, EXTRACTION.z)).toBe(false);
  });

  it('lets reinforcements walk from the road to their posts', () => {
    const stuck = REINFORCEMENTS.flatMap((post, i) =>
      ROAD.flatMap((from) => clear([from, ...post.via, post]).map((at) => ({ post: i, at }))),
    );
    expect(stuck.slice(0, 5)).toEqual([]);
  });

  it('lets the attack walk in by the gate or the breach to the cell door', () => {
    const byGate = [START, toWorld(-1.5, 30), toWorld(0, 19), toWorld(0, 10), toWorld(-8, 6), doorstep];
    expect(clear(byGate)).toEqual([]);
    const byBreach = [toWorld(29, -0.25), toWorld(20, -0.25), toWorld(8, -0.5), toWorld(-8, -1), doorstep];
    expect(clear(byBreach)).toEqual([]);
  });

  it('keeps the cell shut until its door opens, then lets DeDee out to the Extraction Zone', () => {
    openCell(false);
    expect(walkable(doorstep, CAPTIVE)).not.toBeNull();
    openCell(true);
    const out = [CAPTIVE, ...CELL_EXIT, doorstep, toWorld(-9, 5), toWorld(0, 10), toWorld(0, 19), toWorld(-20, 24), EXTRACTION];
    expect(clear(out)).toEqual([]);
    openCell(false);
    expect(walkable(doorstep, CAPTIVE)).not.toBeNull();
  });

  it('walls off the station house', () => {
    const at = toWorld(STATION.u, STATION.v);
    expect(query.isBlocked(at.x, at.z, 0.45)).toBe(true);
  });

  it('keeps its pieces apart from each other', () => {
    const pieces = rescueCover();
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        expect(Math.hypot(pieces[i].x - pieces[j].x, pieces[i].z - pieces[j].z)).toBeGreaterThan(0.6);
      }
    }
    expect(pieces).toHaveLength(PIECES.length);
  });
});

/** The story fought in the real town: the player stands where the test puts them and takes no harm. */
function story(difficulty: Difficulty = 'normal') {
  openCell(true);
  const combat = createCombat(world, query, seeded(1));
  const intent = createIntent();
  let immortal = true;
  const sim = createSim(query, { x: START.x, z: START.z, yaw: START.yaw }, (frame, dt) => {
    combat.command(frame);
    combat.step(sim.player, frame, dt);
    combat.events.drain(() => {}, () => {});
    if (immortal && combat.state.status === 'fighting') combat.state.health = 100;
  });
  const mission = createRescue(difficulty, openCell);
  combat.start(difficulty, { squad: squadFor('john').filter((id) => id !== 'dedee'), around: sim.player, mission });
  let most = 0;
  const alive = () => combat.bots.filter((bot) => bot.alive).length;
  const run = (seconds: number, keep = () => {}) => {
    for (let k = 0; k < Math.round(seconds / STEP); k++) {
      sim.run(1, intent);
      keep();
      most = Math.max(most, alive());
    }
  };
  const calm = () => {
    for (const bot of combat.bots) bot.alive = false;
  };
  const place = (at: Spot) => Object.assign(sim.player, { x: at.x, z: at.z });
  const dedee = () => combat.squad.find((mate) => mate.active && mate.id === 'dedee');
  /** Holds OPEN CELL at the door for `seconds`, with no enemy left to interfere. */
  const hold = (seconds: number) => {
    place(doorstep);
    intent.revive = true;
    run(seconds, calm);
    intent.revive = false;
  };
  return {
    combat,
    intent,
    run,
    alive,
    calm,
    place,
    hold,
    dedee,
    status: () => combat.mission!,
    most: () => most,
    mortal: () => (immortal = false),
  };
}

describe('the Rescue story', () => {
  it('starts with the guards at their posts and DeDee captive, under the cap for each Difficulty', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const plan = RESCUE_PLANS[difficulty];
      expect(plan.guards).toBeGreaterThanOrEqual(12);
      expect(plan.guards).toBeLessThanOrEqual(16);
      expect(plan.reinforcements).toBeGreaterThanOrEqual(10);
      expect(plan.reinforcements).toBeLessThanOrEqual(14);
      expect(plan.alive).toBeLessThanOrEqual(18);
      expect(plan.alive).toBeLessThanOrEqual(MAX_BOTS);
      const { combat, status, alive, dedee } = story(difficulty);
      expect(status()).toMatchObject({ story: 'rescue', phase: 'breach' });
      expect(status().captive).toMatchObject({ id: 'dedee', captive: true });
      expect(dedee()).toBeUndefined();
      expect(combat.squad.filter((mate) => mate.active).map((mate) => mate.id)).toEqual(['peter', 'samuel']);
      expect(alive()).toBe(plan.guards);
      expect(combat.state.total).toBe(plan.guards + plan.reinforcements);
      // The door is shut again from the start.
      expect(walkable(doorstep, CAPTIVE)).not.toBeNull();
    }
  });

  it('opens the cell only while OPEN CELL is held by the door', () => {
    const { status, run, place, hold, calm, dedee } = story();
    place(doorstep);
    run(1, calm);
    expect(status()).toMatchObject({ phase: 'unlock', holding: true, progress: 0 });
    hold(CELL_SECONDS / 2);
    expect(status().progress).toBeGreaterThan(0.45);
    // Letting go starts it over.
    run(0.1, calm);
    expect(status().progress).toBe(0);
    place(GATE);
    hold(0.1);
    run(0.1);
    expect(dedee()).toBeUndefined();
    hold(CELL_SECONDS + 0.1);
    expect(status()).toMatchObject({ phase: 'escort', captive: null, holding: false });
    expect(dedee()).toMatchObject({ health: 100, down: false });
    expect(walkable(doorstep, CAPTIVE)).toBeNull();
  });

  it('walks DeDee out of her cell and brings the reinforcements, never past the cap', () => {
    const { status, run, hold, most, combat, dedee } = story('hard');
    const plan = RESCUE_PLANS.hard;
    hold(CELL_SECONDS + 0.1);
    run(8);
    expect(status().phase).toBe('escort');
    const her = dedee()!;
    expect(localU(her.x, her.z)).toBeGreaterThan(LOCKUP.u1);
    run(40);
    expect(combat.state.sent).toBeGreaterThan(plan.guards);
    expect(most()).toBeLessThanOrEqual(plan.alive);
  });

  it('is won once the player and DeDee both stand in the Extraction Zone', () => {
    const { combat, status, run, hold, place, calm, dedee } = story();
    hold(CELL_SECONDS + 0.1);
    place(EXTRACTION);
    run(0.5, calm);
    expect(combat.state.status).not.toBe('over');
    Object.assign(dedee()!, { x: EXTRACTION.x + 1, z: EXTRACTION.z });
    run(0.5, calm);
    expect(status().phase).toBe('escort');
    expect(combat.state.won).toBe(true);
    expect(combat.state.status).toBe('over');
  });

  it('is lost when DeDee bleeds out', () => {
    const { combat, run, hold, calm, dedee } = story();
    hold(CELL_SECONDS + 0.1);
    const her = dedee()!;
    Object.assign(her, { health: 0, down: true, bleed: DEDEE_BLEED });
    run(DEDEE_BLEED - 1, calm);
    expect(combat.state.status).not.toBe('over');
    run(2, calm);
    expect(combat.state.status).toBe('over');
    expect(combat.state.won).toBe(false);
  });

  it('is lost when the player falls', () => {
    const { combat, status, run, mortal } = story();
    mortal();
    combat.state.health = 1;
    const bot = combat.bots.find((b) => b.alive)!;
    Object.assign(bot, { x: START.x, z: START.z - 6, cooldown: 0 });
    for (let k = 0; k < 40 && combat.state.status !== 'over'; k++) run(0.5);
    expect(combat.state.status).toBe('over');
    expect(combat.state.won).toBe(false);
    expect(status().story).toBe('rescue');
  });
});
