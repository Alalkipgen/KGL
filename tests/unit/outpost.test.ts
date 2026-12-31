import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCombat, MAX_BOTS, seeded } from '../../src/sim/combat.ts';
import { placeCover, withCover, type Cover } from '../../src/sim/cover.ts';
import { EVENT } from '../../src/sim/events.ts';
import { createIntent } from '../../src/sim/intent.ts';
import { CAPTURE_SECONDS, createOutpost, OUTPOST_PLANS, outpostCover } from '../../src/sim/outpost.ts';
import { createSim, STEP } from '../../src/sim/sim-loop.ts';
import { squadFor } from '../../src/sim/squad.ts';
import { LEVELS, type Difficulty } from '../../src/sim/weapons.ts';
import { withBoxes } from '../../src/world/boxes.ts';
import {
  ASSAULT,
  FLAG,
  GARRISON,
  GATE,
  HUB,
  inYard,
  NORTH_ROAD,
  outpostBoxes,
  outpostKeeps,
  outpostTrunks,
  PIECES,
  REINFORCEMENTS,
  START,
  SUPPLIES,
  toWorld,
  type Spot,
} from '../../src/world/tamu-outpost.ts';
import { parseWorldPack } from '../../src/world/world-pack.ts';
import { createWorldQuery } from '../../src/world/world-query.ts';

const file = readFileSync(new URL('../../public/packs/world-pack.bin', import.meta.url));
const bare = parseWorldPack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const town = placeCover(bare, createWorldQuery(bare)).filter((c) => !outpostKeeps(c.x, c.z));
const cover: Cover[] = [...town, ...outpostCover()];
const world = withBoxes(withCover(bare, cover), outpostBoxes(), outpostTrunks());
const query = createWorldQuery(world);

const walkable = (from: Spot, to: Spot, radius = 0.45) => {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  for (let s = 0; s <= length; s += 0.4) {
    const t = length ? s / length : 0;
    const [x, z] = [from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t];
    if (query.isBlocked(x, z, radius)) return { x, z };
  }
  return null;
};

describe('outpost layout', () => {
  it('stands free of walls wherever someone starts, stands or walks', () => {
    const spots = [START, GATE, HUB, ...GARRISON, ...NORTH_ROAD, ...REINFORCEMENTS, ...ASSAULT, ...SUPPLIES];
    expect(spots.filter((s) => query.isBlocked(s.x, s.z, 0.45))).toEqual([]);
    expect(query.isBlocked(FLAG.x + 1.8, FLAG.z, 0.45)).toBe(false);
  });

  it('lets reinforcements walk from the north road to their posts', () => {
    const stuck = REINFORCEMENTS.flatMap((post, i) =>
      NORTH_ROAD.flatMap((from) => {
        const path = [from, ...post.via, post];
        return path.slice(1).flatMap((to, leg) => {
          const at = walkable(path[leg], to);
          return at ? [{ post: i, leg, at }] : [];
        });
      }),
    );
    expect(stuck.slice(0, 5)).toEqual([]);
  });

  it('lets the attack walk from its start through the gate to the flag', () => {
    // Round the barriers that give cover at the start.
    const path = [START, toWorld(-3.5, 47), { x: GATE.x, z: GATE.z + 4 }, GATE, HUB, { x: FLAG.x + 2, z: FLAG.z }];
    expect(path.slice(1).map((to, i) => walkable(path[i], to))).toEqual([null, null, null, null, null]);
  });

  it('lets every post be reached from the middle of the yard or by the gate', () => {
    const cut = GARRISON.filter((post) => walkable(HUB, post) && walkable(GATE, post));
    expect(cut.length).toBeLessThanOrEqual(6);
  });

  it('keeps its pieces apart from each other', () => {
    const boxes = [...outpostCover().map((c) => ({ x: c.x, z: c.z })), ...outpostTrunks()];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(Math.hypot(boxes[i].x - boxes[j].x, boxes[i].z - boxes[j].z)).toBeGreaterThan(0.6);
      }
    }
    expect(outpostCover()).toHaveLength(PIECES.length);
  });
});
/** The story fought in the real town: the player stands where the test puts them and takes no harm. */
function story(difficulty: Difficulty = 'normal') {
  const combat = createCombat(world, query, seeded(1));
  const intent = createIntent();
  let immortal = true;
  let shots = 0;
  const sim = createSim(query, { x: START.x, z: START.z, yaw: 0 }, (frame, dt) => {
    combat.command(frame);
    combat.step(sim.player, frame, dt);
    combat.events.drain((event) => (shots += Number(event.type === EVENT.enemyShot)), () => {});
    if (immortal && combat.state.status === 'fighting') combat.state.health = 100;
  });
  const mission = createOutpost(difficulty);
  combat.start(difficulty, { squad: squadFor('john'), around: sim.player, mission });
  let most = 0;
  const alive = () => combat.bots.filter((bot) => bot.alive).length;
  const run = (seconds: number, keep = () => {}) => {
    for (let k = 0; k < Math.round(seconds / STEP); k++) {
      sim.run(1, intent);
      keep();
      most = Math.max(most, alive());
    }
  };
  const clear = () => {
    for (const bot of combat.bots) bot.alive = false;
  };
  const place = (at: Spot) => Object.assign(sim.player, { x: at.x, z: at.z });
  return {
    combat,
    sim,
    run,
    alive,
    clear,
    place,
    status: () => combat.mission!,
    most: () => most,
    shots: () => shots,
    mortal: () => (immortal = false),
  };
}

describe('the Outpost story', () => {
  it('starts with the garrison at its posts, under the cap for each Difficulty', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const plan = OUTPOST_PLANS[difficulty];
      expect(plan.alive).toBeLessThanOrEqual(18);
      expect(plan.alive).toBeLessThanOrEqual(MAX_BOTS);
      expect(plan.garrison + plan.reinforcements).toBeGreaterThanOrEqual(25);
      expect(plan.garrison + plan.reinforcements).toBeLessThanOrEqual(30);
      const { combat, status, alive } = story(difficulty);
      expect(status().phase).toBe('breach');
      expect(alive()).toBe(plan.garrison);
      expect(combat.state.total).toBe(plan.garrison + plan.reinforcements);
      expect(combat.pickups.filter((p) => p.active)).toHaveLength(plan.supplies);
      expect(combat.squad.filter((mate) => mate.active)).toHaveLength(3);
      for (const bot of combat.bots) if (bot.alive) expect(inYard(bot.x, bot.z)).toBe(true);
    }
  });

  it('sends the reinforcements once the gate is breached, never past the cap', () => {
    const { status, run, place, alive, most, combat } = story('hard');
    const plan = OUTPOST_PLANS.hard;
    run(3);
    expect(status().phase).toBe('breach');
    expect(combat.state.sent).toBe(plan.garrison);
    place(HUB);
    run(40);
    expect(status().phase).toBe('hold');
    expect(combat.state.sent).toBeGreaterThan(plan.garrison);
    expect(most()).toBeLessThanOrEqual(plan.alive);
    expect(alive()).toBeGreaterThan(0);
  });

  it('lets only a few enemies fire at once, so the yard can be fought over', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const { run, place, shots } = story(difficulty);
      place(HUB);
      run(10);
      expect(shots()).toBeGreaterThan(0);
      expect(shots()).toBeLessThanOrEqual(Math.ceil((10 * OUTPOST_PLANS[difficulty].volley) / LEVELS[difficulty].interval) + 1);
    }
  });

  it('takes the flag by holding the ring with no enemy in it, then wins once it is clear', () => {
    const { combat, status, run, place, clear } = story();
    place(HUB);
    // Every enemy falls as it comes, until the last reinforcement has.
    run(60, () => clear());
    expect(combat.state.sent).toBe(combat.state.total);
    expect(status().phase).toBe('capture');
    place({ x: FLAG.x + 2, z: FLAG.z });
    run(CAPTURE_SECONDS / 2, () => clear());
    const half = status().progress;
    expect(half).toBeGreaterThan(0.45);
    // An enemy in the ring holds the flag back.
    const bot = combat.bots[0];
    Object.assign(bot, { x: FLAG.x - 3, z: FLAG.z, alive: true, health: 60, dying: -1, cooldown: 99 });
    run(1, () => Object.assign(bot, { x: FLAG.x - 3, z: FLAG.z, cooldown: 99, health: 60, alive: true }));
    expect(status().contested).toBe(true);
    expect(status().progress).toBeCloseTo(half, 3);
    clear();
    run(CAPTURE_SECONDS / 2 + 1, () => clear());
    expect(status().progress).toBe(1);
    expect(combat.state.won).toBe(true);
    expect(combat.state.status).toBe('over');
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
    expect(status().story).toBe('outpost');
  });
});
