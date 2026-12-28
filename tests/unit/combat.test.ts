import { describe, expect, it, vi } from 'vitest';
import {
  createCombat,
  magnification,
  NEUTRAL_GAP,
  PLAYER_HEALTH,
  PRONE_EYE,
  seeded,
  SPAWN_FAR,
  SPAWN_NEAR,
  botKind,
} from '../../src/sim/combat.ts';
import { ACTION, createIntent, type Intent } from '../../src/sim/intent.ts';
import { EVENT } from '../../src/sim/events.ts';
import { LIFT, SHOULDER } from '../../src/sim/camera-rig.ts';
import { createNav } from '../../src/sim/nav.ts';
import { createSim, EYE_HEIGHT, LEAN, STEP } from '../../src/sim/sim-loop.ts';
import { LEVELS, SIGHTS, WALL, WEAPON, WEAPONS } from '../../src/sim/weapons.ts';
import type { Site } from '../../src/world/world-pack.ts';
import { buildRoadGraph, markBlocked, roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay, worldOf } from './support.ts';

/** A straight road 400 m long through the origin, East to West, with nothing in the way. */
function town(sites: Site[] = [], footprints = [footprint(box(-5, 40, 5, 50))]) {
  const { query } = worldOf(footprints);
  const graph = buildRoadGraph(
    roadWays([
      osmWay(
        1,
        [
          [-200, 0],
          [200, 0],
        ],
        { highway: 'residential' },
      ),
    ]),
  );
  markBlocked(graph, query.isBlocked);
  const roads = {
    x: Float32Array.from(graph.nodes, (n) => n.x),
    z: Float32Array.from(graph.nodes, (n) => n.z),
    id: Uint32Array.from(graph.nodes, (n) => n.id),
    a: Uint32Array.from(graph.edges, (e) => e.a),
    b: Uint32Array.from(graph.edges, (e) => e.b),
    length: Float32Array.from(graph.edges, (e) => e.length),
    roadClass: new Uint8Array(graph.edges.length),
    blocked: Uint8Array.from(graph.edges, (e) => Number(e.blocked)),
  };
  return { query, roads, sites, buildings: [] };
}

function fight(world = town(), seed = 1) {
  const combat = createCombat(world, world.query, seeded(seed));
  const intent = createIntent();
  const sim = createSim(world.query, { x: 0, z: 0, yaw: -Math.PI / 2 }, (frame, dt) => {
    combat.command(frame);
    combat.step(sim.player, frame, dt);
    combat.events.clear();
  });
  const run = (seconds: number, part: Partial<Intent> = {}) => {
    Object.assign(intent, createIntent(), part);
    for (let k = 0; k < Math.round(seconds / STEP); k++) {
      sim.run(1, intent);
      intent.actions = 0;
      intent.weapon = intent.sight = -1;
    }
  };
  return { combat, sim, run };
}

/** A Bot standing still `away` metres East, straight ahead of the player. */
function stand(combat: ReturnType<typeof fight>['combat'], away: number) {
  const bot = combat.bots[0];
  Object.assign(bot, { x: away, z: 0, alive: true, health: 60, kind: 0, cooldown: 99, node: 0, dying: -1 });
  return bot;
}

describe('Wave Survival', () => {
  it('replays a seed and mixes in new Bot kinds as waves go up', () => {
    const [a, b] = [seeded(7), seeded(7)];
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(Array.from({ length: 12 }, (_, i) => botKind(1, i))).toEqual(new Array(12).fill(0));
    expect(new Set(Array.from({ length: 30 }, (_, i) => botKind(4, i)))).toEqual(new Set([0, 1, 2, 3]));
  });

  it('sends a wave onto the roads at a fair distance, away from every Neutral Site', () => {
    const site: Site = { x: 70, z: 0, kind: 'school', neutral: true, name: 'School' };
    const { combat, sim, run } = fight(town([site]));
    combat.start('easy');
    expect(combat.state.status).toBe('break');
    const seen = new Set<number>();
    for (let t = 0; t < 120; t++) {
      run(0.1);
      combat.state.health = PLAYER_HEALTH;
      combat.bots.forEach((bot, i) => {
        if (!bot.alive || seen.has(i)) return;
        seen.add(i);
        const away = Math.hypot(bot.x - sim.player.x, bot.z - sim.player.z);
        expect(away).toBeGreaterThan(SPAWN_NEAR - 2);
        expect(away).toBeLessThan(SPAWN_FAR + 2);
        expect(Math.hypot(bot.x - site.x, bot.z - site.z)).toBeGreaterThan(NEUTRAL_GAP - 2);
      });
    }
    expect(combat.state.status).toBe('fighting');
    expect(combat.state.wave).toBe(1);
    expect(combat.state.total).toBe(LEVELS.easy.bots);
    expect(seen.size).toBe(LEVELS.easy.bots);
  });

  it('spends ammunition, reloads, and counts a kill', () => {
    const { combat, run } = fight();
    combat.start('easy');
    combat.state.autoFire = false;
    const bot = stand(combat, 12);
    run(0.5, { weapon: WEAPON.pistol });
    run(1.5, { fire: true });
    expect(bot.alive).toBe(false);
    expect(combat.state.kills).toBe(1);
    expect(combat.state.score).toBeGreaterThanOrEqual(100);
    const spent = WEAPONS[WEAPON.pistol].magazine - combat.state.ammo[WEAPON.pistol];
    expect(spent).toBeGreaterThan(0);
    run(STEP, { actions: ACTION.reload });
    expect(combat.state.reloading).toBeGreaterThan(0);
    run(2);
    expect(combat.state.ammo[WEAPON.pistol]).toBe(WEAPONS[WEAPON.pistol].magazine);
  });

  it('fires at a Bot under the crosshair on its own, unless auto fire is off', () => {
    const { combat, run } = fight();
    combat.start('easy');
    stand(combat, 20);
    run(0.3);
    expect(combat.state.ammo[WEAPON.m4]).toBeLessThan(WEAPONS[WEAPON.m4].magazine);
    combat.start('easy');
    combat.state.autoFire = false;
    stand(combat, 20);
    run(0.3);
    expect(combat.state.ammo[WEAPON.m4]).toBe(WEAPONS[WEAPON.m4].magazine);
  });

  it('takes only the Scopes each Weapon has and magnifies by them', () => {
    const { combat, run } = fight();
    combat.start('easy');
    combat.state.autoFire = false;
    const eight = SIGHTS.findIndex((s) => s.zoom === 8);
    run(STEP, { actions: ACTION.scope });
    expect(magnification(combat.state)).toBe(SIGHTS[WEAPONS[WEAPON.m4].sight].zoom);
    run(STEP, { sight: eight });
    expect(magnification(combat.state)).toBe(SIGHTS[WEAPONS[WEAPON.m4].mount].zoom);
    run(0.5, { weapon: WEAPON.pistol });
    expect(magnification(combat.state)).toBe(1);
    run(STEP, { sight: eight });
    expect(combat.state.sight[WEAPON.pistol]).toBeLessThanOrEqual(WEAPONS[WEAPON.pistol].mount);
    run(0.5, { weapon: WEAPON.knife });
    run(STEP, { actions: ACTION.scope });
    expect(combat.state.scoped).toBe(false);
  });

  it('jumps and lies down, and a jump while low only stands up', () => {
    const { combat, sim, run } = fight();
    combat.start('easy');
    run(0.1, { actions: ACTION.jump });
    expect(sim.player.eye).toBeGreaterThan(EYE_HEIGHT + 0.25);
    run(1);
    expect(sim.player.eye).toBeCloseTo(EYE_HEIGHT, 2);
    run(1, { actions: ACTION.prone });
    expect(combat.state.prone).toBe(true);
    expect(sim.player.eye).toBeCloseTo(PRONE_EYE, 2);
    run(1, { actions: ACTION.jump });
    expect(combat.state.prone).toBe(false);
    expect(sim.player.eye).toBeCloseTo(EYE_HEIGHT, 2);
    run(0.1, { actions: ACTION.crouch });
    run(0.1, { actions: ACTION.prone });
    expect([combat.state.crouched, combat.state.prone]).toEqual([false, true]);
  });

  it('puts a shield wall up ahead', () => {
    const { combat, run } = fight();
    combat.start('easy');
    run(STEP, { actions: ACTION.wall });
    const wall = combat.walls.find((w) => w.active)!;
    expect((wall.ax + wall.bx) / 2).toBeCloseTo(WALL.ahead, 1);
    expect(combat.state.walls).toBe(WALL.carried - 1);
  });

  it('never calls an airstrike near a Neutral Site', () => {
    const near: Site = { x: 0, z: 8, kind: 'school', neutral: true, name: 'School' };
    for (const [sites, raided] of [
      [[near], false],
      [[], true],
    ] as const) {
      const { combat, run } = fight(town([...sites]));
      combat.start('hard');
      combat.state.wave = LEVELS.hard.raidFrom - 1;
      let warned = false;
      for (let t = 0; t < 1200 && !warned; t++) {
        run(0.1);
        combat.state.health = PLAYER_HEALTH;
        warned = combat.state.raid.warning > 0;
      }
      expect(warned).toBe(raided);
    }
  });

  it('ends the fight when health runs out', () => {
    const { combat, run } = fight();
    combat.start('hard');
    combat.state.health = 1;
    combat.state.autoFire = false;
    for (let i = 0; i < 4; i++) {
      stand(combat, 10);
      Object.assign(combat.bots[0], { cooldown: 0, seen: 5 });
      run(1);
      if (combat.state.status === 'over') break;
    }
    expect(combat.state.status).toBe('over');
    expect(combat.state.health).toBe(0);
  });
});

describe('Bot paths', () => {
  it('leads each node towards the player and skips blocked edges', () => {
    const open = town();
    const nav = createNav(open.roads, open.query);
    nav.target(-190, 0);
    let node = nav.nearest(190, 0);
    for (let k = 0; k < 100; k++) node = nav.closer(node);
    expect(open.roads.x[node]).toBeCloseTo(-190, -1.5);

    const cut = town([], [footprint(box(-3, -4, 3, 4))]);
    const split = createNav(cut.roads, cut.query);
    split.target(-190, 0);
    expect(split.distance[split.nearest(190, 0)]).toBe(Infinity);
  });

  it('peeks out to either side and back, short of walls, and never lying down', () => {
    const { combat, sim, run } = fight();
    combat.start('easy');
    run(1, { actions: ACTION.peekRight });
    expect(combat.state.lean).toBe(1);
    // Facing East, the right side is South.
    expect(sim.eye().z).toBeCloseTo(LEAN);
    expect(sim.eye().roll).toBeLessThan(0);
    expect(sim.player.z).toBeCloseTo(0);
    run(1, { actions: ACTION.peekLeft });
    expect(sim.eye().z).toBeCloseTo(-LEAN);
    run(1, { actions: ACTION.peekLeft });
    expect([combat.state.lean, sim.eye().z]).toEqual([0, 0]);
    run(1, { actions: ACTION.peekLeft });
    run(1, { actions: ACTION.prone });
    expect([combat.state.lean, sim.player.lean]).toEqual([0, 0]);

    const walled = fight(town([], [footprint(box(-5, 0.5, 5, 3))]));
    walled.combat.start('easy');
    walled.run(1, { actions: ACTION.peekRight });
    expect(walled.sim.player.lean).toBeCloseTo(0.25);
  });
});

describe('third person', () => {
  /** A wall ahead and to the left: the shoulder sees past it, the muzzle does not. */
  const corner = () => town([], [footprint(box(0.6, -3, 1, 0.35))]);
  const heard = (combat: ReturnType<typeof fight>['combat']) => vi.spyOn(combat.events, 'add');

  it('sends shots from the muzzle to the point under the crosshair', () => {
    const { combat, run } = fight(town([], [footprint(box(5, -4, 6, 4))]));
    combat.start('easy');
    combat.state.third = true;
    const events = heard(combat);
    run(0.3, { fire: true });
    const shots = events.mock.calls.filter(([type]) => type === EVENT.shot);
    expect(shots.length).toBeGreaterThan(0);
    for (const [, , x, , z, tx, ty, tz] of shots) {
      // From the muzzle, to the shoulder's line on the wall, beside and above the head.
      expect([x, z]).toEqual([expect.closeTo(0.5), expect.closeTo(0.25)]);
      expect(tx).toBeCloseTo(5);
      expect(Math.abs(tz! - SHOULDER)).toBeLessThan(0.15);
      expect(Math.abs(ty! - (EYE_HEIGHT + LIFT.stand))).toBeLessThan(0.2);
    }
    expect(combat.state.blocked).toBe(false);
  });

  it('does not shoot through a corner the camera sees past', () => {
    const { combat, run } = fight(corner());
    combat.start('easy');
    combat.state.third = true;
    const bot = stand(combat, 12);
    bot.z = 0.5;
    run(0.5);
    expect(combat.state.blocked).toBe(true);
    expect(combat.state.onTarget).toBe(false);
    expect(combat.state.ammo[WEAPON.m4]).toBe(WEAPONS[WEAPON.m4].magazine);
    run(1, { fire: true });
    expect(bot.health).toBe(60);
    run(0.5, { weapon: WEAPON.rpg });
    const events = heard(combat);
    run(0.5, { fire: true });
    const blast = events.mock.calls.find(([type]) => type === EVENT.explosion)!;
    expect(blast[2]).toBeLessThan(0.6);
    expect(bot.health).toBe(60);
  });

  it('lets the crosshair decide past a far corner', () => {
    // The gun's line clips its edge 20 m out; the shoulder's passes just beside it.
    const { combat, run } = fight(town([], [footprint(box(20, -3, 21, 0.42))]));
    combat.start('easy');
    combat.state.third = true;
    const bot = stand(combat, 30);
    bot.z = SHOULDER;
    run(1);
    expect(combat.state.blocked).toBe(false);
    expect(bot.alive).toBe(false);
  });

  it('shoots past the corner once stepped clear of it', () => {
    const { combat, sim, run } = fight(corner());
    combat.start('easy');
    combat.state.third = true;
    const bot = stand(combat, 12);
    bot.z = 0.9;
    sim.place({ x: 0, z: 0.4, yaw: -Math.PI / 2 });
    run(1);
    expect(combat.state.blocked).toBe(false);
    expect(bot.alive).toBe(false);
  });

  it('never fires a rocket through a wall right ahead, in first person either', () => {
    const { combat, run } = fight(town([], [footprint(box(0.6, -5, 2, 5))]));
    combat.start('easy');
    combat.state.autoFire = false;
    const bot = stand(combat, 4);
    run(0.5, { weapon: WEAPON.rpg });
    const events = heard(combat);
    run(0.5, { fire: true });
    const blast = events.mock.calls.find(([type]) => type === EVENT.explosion)!;
    expect(blast[2]).toBeLessThan(0.6);
    expect(bot.health).toBe(60);
  });
});
