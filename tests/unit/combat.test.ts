import { describe, expect, it, vi } from 'vitest';
import {
  BOT_VARIANTS,
  createCombat,
  LAST_FEW,
  LOST_SECONDS,
  magnification,
  MAX_BOTS,
  NEUTRAL_GAP,
  PLAYER_HEALTH,
  PRONE_EYE,
  seeded,
  SPAWN_FAR,
  SPAWN_GAP,
  SPAWN_NEAR,
  botKind,
  HOLSTER_PACE,
} from '../../src/sim/combat.ts';
import { ACTION, createIntent, type Intent } from '../../src/sim/intent.ts';
import { EVENT } from '../../src/sim/events.ts';
import { LIFT, SHOULDER } from '../../src/sim/camera-rig.ts';
import { createNav } from '../../src/sim/nav.ts';
import { createSim, EYE_HEIGHT, LEAN, STEP } from '../../src/sim/sim-loop.ts';
import { LEVELS, SIGHTS, WALL, WEAPON, WEAPONS } from '../../src/sim/weapons.ts';
import type { Point } from '../../src/geo/projection.ts';
import type { Site } from '../../src/world/world-pack.ts';
import type { OsmElement } from '../../tools/map-builder/raw.ts';
import { buildRoadGraph, markBlocked, roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay, worldOf } from './support.ts';

const street = (id: number, points: Point[], nodes?: number[]) =>
  osmWay(id, points, { highway: 'residential' }, nodes);

/** A straight road 400 m long through the origin, East to West, with nothing in the way. */
function town(
  sites: Site[] = [],
  footprints = [footprint(box(-5, 40, 5, 50))],
  ways: OsmElement[] = [
    street(1, [
      [-200, 0],
      [200, 0],
    ]),
  ],
) {
  const { query } = worldOf(footprints);
  const graph = buildRoadGraph(roadWays(ways));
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

/** Streets every 80 m both ways, 320 m square round the origin, and nothing in the way. */
function grid() {
  const lines = [-160, -80, 0, 80, 160];
  const junction = (i: number, j: number) => 1 + i * lines.length + j;
  return town(
    [],
    [footprint(box(300, 300, 310, 310))],
    [
      ...lines.map((z, j) =>
        street(
          100 + j,
          lines.map((x): Point => [x, z]),
          lines.map((_, i) => junction(i, j)),
        ),
      ),
      ...lines.map((x, i) =>
        street(
          200 + i,
          lines.map((z): Point => [x, z]),
          lines.map((_, j) => junction(i, j)),
        ),
      ),
    ],
  );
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

  it('mixes the three Bot Variants evenly, the same way each time', () => {
    const wave = () => {
      const { combat, run } = fight(grid());
      combat.start('normal');
      // No shots, so no Bot dies and unbalances the mix.
      combat.state.autoFire = false;
      for (let t = 0; t < 200; t++) {
        run(0.1);
        combat.state.health = PLAYER_HEALTH;
      }
      return combat.bots.filter((bot) => bot.alive).map((bot) => bot.variant);
    };
    const variants = wave();
    expect(variants.length).toBeGreaterThan(3);
    const counts = BOT_VARIANTS.map((variant) => variants.filter((v) => v === variant).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(wave()).toEqual(variants);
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

  it('leaves firing to the player until Auto Fire is turned on', () => {
    const { combat, run } = fight();
    expect(combat.state.autoFire).toBe(false);
    expect(combat.state.aimAssist).toBe(true);
    combat.start('easy');
    stand(combat, 20);
    run(0.3);
    expect(combat.state.onTarget).toBe(true);
    expect(combat.state.ammo[WEAPON.m4]).toBe(WEAPONS[WEAPON.m4].magazine);
    combat.state.autoFire = true;
    run(0.3);
    expect(combat.state.ammo[WEAPON.m4]).toBeLessThan(WEAPONS[WEAPON.m4].magazine);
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
    expect(sim.player.eye).toBeGreaterThan(EYE_HEIGHT + 0.35);
    // Up 0.80 m in a third of a second; a press in the air adds nothing.
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      run(STEP, { actions: i === 5 ? ACTION.jump : 0 });
      peak = Math.max(peak, sim.player.eye);
    }
    expect(peak).toBeGreaterThan(EYE_HEIGHT + 0.7);
    expect(peak).toBeLessThan(EYE_HEIGHT + 0.85);
    run(0.4);
    expect(sim.player.eye).toBeCloseTo(EYE_HEIGHT, 2);
    run(1);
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
    combat.state.autoFire = true;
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
    combat.state.autoFire = true;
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
    combat.state.autoFire = true;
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

describe('open-map Bots', () => {
  type Fight = ReturnType<typeof fight>;

  /** A fight that stays between waves, so only the Bots a test puts down are about. */
  function quiet(world = town()) {
    const game = fight(world);
    game.combat.start('easy');
    game.combat.state.autoFire = false;
    game.combat.state.pause = 1e9;
    const nav = createNav(world.roads, world.query);
    const place = (i: number, x: number, z: number) => {
      const bot = game.combat.bots[i];
      Object.assign(bot, { x, z, alive: true, health: 60, kind: 0, cooldown: 99, dying: -1 });
      Object.assign(bot, { mode: 'patrol', from: -1, node: nav.nearest(x, z), pause: 0, seen: 0, look: 0 });
      return bot;
    };
    return { ...game, nav, place };
  }

  /** Calls `seen` for every Bot as it appears in the first wave. */
  function arrivals({ combat, run }: Fight, seen: (index: number) => void) {
    let sent = 0;
    for (let k = 0; k < 1200 && !(combat.state.wave && sent === combat.state.total); k++) {
      run(STEP * 2);
      combat.state.health = PLAYER_HEALTH;
      if (combat.state.sent === sent) continue;
      sent = combat.state.sent;
      // Slots fill in order while nobody dies.
      seen(sent - 1);
    }
    expect(sent).toBe(combat.state.total);
  }

  it('never stacks Bots as they appear, where the roads have room', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const game = fight(grid(), seed);
      game.combat.start('hard');
      game.combat.state.autoFire = false;
      arrivals(game, (i) => {
        const { bots } = game.combat;
        for (let k = 0; k < i; k++)
          expect(Math.hypot(bots[k].x - bots[i].x, bots[k].z - bots[i].z)).toBeGreaterThan(SPAWN_GAP - 0.2);
      });
    }
  });

  it('keeps every Difficulty inside the pool', () => {
    expect(MAX_BOTS).toBe(24);
    for (const level of Object.values(LEVELS)) expect(level.alive).toBeLessThanOrEqual(MAX_BOTS);
  });

  /** Runs a later hard wave until `full` Bots are alive, checking each arrives clear of the rest. */
  function fill(full: number, seed: number) {
    const game = fight(grid(), seed);
    const { bots, state } = game.combat;
    game.combat.start('hard');
    state.autoFire = false;
    // The third wave is 22 strong, the fourth 27.
    state.wave = full > 22 ? 3 : 2;
    const alive = () => bots.filter((bot) => bot.alive);
    let sent = 0;
    for (let k = 0; k < 1500 && alive().length < full; k++) {
      game.run(STEP * 2);
      state.health = PLAYER_HEALTH;
      if (state.sent === sent) continue;
      sent = state.sent;
      const bot = bots[sent - 1];
      for (const other of alive())
        if (other !== bot)
          expect(Math.hypot(other.x - bot.x, other.z - bot.z)).toBeGreaterThan(SPAWN_GAP - 0.2);
    }
    // Longer than the next Bot would take, had the wave room for it.
    for (let t = 0; t < 30; t++) {
      game.run(0.1);
      state.health = PLAYER_HEALTH;
    }
    return alive().length;
  }

  it('has 20 Bots about in a later hard wave, each arriving clear of the rest', () => {
    for (let seed = 1; seed <= 3; seed++) expect(fill(LEVELS.hard.alive, seed)).toBe(20);
  });

  it('can fill the whole pool with well spaced Bots', () => {
    const { alive } = LEVELS.hard;
    LEVELS.hard.alive = MAX_BOTS;
    try {
      expect(fill(MAX_BOTS, 1)).toBe(MAX_BOTS);
    } finally {
      LEVELS.hard.alive = alive;
    }
  });

  it('sends most Bots ahead of the player, whichever way they face', () => {
    // East, then West.
    for (const way of [1, -1]) {
      let ahead = 0;
      let behind = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const game = fight(grid(), seed);
        game.combat.start('normal');
        game.combat.state.autoFire = false;
        game.sim.place({ x: 0, z: 0, yaw: (-way * Math.PI) / 2 });
        arrivals(game, (i) => {
          const x = game.combat.bots[i].x * way;
          if (x > 0.5) ahead++;
          else if (x < -0.5) behind++;
        });
      }
      expect(ahead / (ahead + behind)).toBeGreaterThan(0.58);
      expect(behind).toBeGreaterThan(20);
    }
  });

  it('moves a Bot left far behind back round the player, without counting it', () => {
    const { combat, run, place } = quiet();
    Object.assign(combat.state, { wave: 3, total: 10, sent: 4, kills: 2 });
    // Behind a house and past the recycling distance.
    const hidden = place(0, 0, 190);
    // Far down the open street, where the player can still see it.
    const inView = place(1, 190, 0);
    run(1);
    expect(Math.hypot(hidden.x, hidden.z)).toBeLessThan(SPAWN_FAR + 3);
    expect(hidden.alive).toBe(true);
    expect(Math.hypot(inView.x, inView.z)).toBeGreaterThan(170);
    expect(combat.state).toMatchObject({ wave: 3, total: 10, sent: 4, kills: 2 });
  });

  it('patrols its street instead of rushing a player it has not noticed', () => {
    const { run, nav, place } = quiet();
    const bot = place(0, 80, 0);
    Object.assign(bot, { from: nav.nearest(75, 0), node: nav.nearest(100, 0) });
    run(8);
    expect(bot.mode).toBe('patrol');
    expect(bot.x).toBeGreaterThan(88);
  });

  it('turns alert on hearing gunfire, and further off on hearing a rocket', () => {
    const { combat, run, place } = quiet();
    const near = place(0, 0, 60);
    const far = place(1, 0, 95);
    run(0.5);
    expect([near.mode, far.mode]).toEqual(['patrol', 'patrol']);
    run(0.2, { fire: true });
    expect([near.mode, far.mode]).toEqual(['alert', 'patrol']);
    run(0.5, { weapon: WEAPON.rpg });
    run(0.2, { fire: true });
    expect(combat.state.ammo[WEAPON.rpg]).toBe(0);
    expect(far.mode).toBe('alert');
  });

  it('turns alert when hurt, and calls the Bots close by', () => {
    const { combat, run, place } = quiet();
    const hurt = place(0, 0, 60);
    const beside = place(1, 20, 60);
    const apart = place(2, 0, 110);
    Object.assign(combat.zones[0], { kind: 'fire', active: true, x: 0, z: 60, radius: 2, life: 1, span: 1 });
    run(0.5);
    expect(hurt.health).toBeLessThan(60);
    expect([hurt.mode, beside.mode, apart.mode]).toEqual(['alert', 'alert', 'patrol']);
  });

  it('goes back to patrol once the player is long out of sight and far off', () => {
    const { run, place } = quiet();
    const bot = place(0, 0, 150);
    Object.assign(bot, { mode: 'alert', alertTimer: LOST_SECONDS });
    run(LOST_SECONDS - 1);
    expect(bot.mode).toBe('alert');
    run(2);
    expect(bot.mode).toBe('patrol');
  });

  it('brings the last Bots of a wave to the player', () => {
    const away = (left: number) => {
      const { combat, run, nav, place } = quiet();
      Object.assign(combat.state, { status: 'fighting', wave: 1, total: left, sent: left });
      const bot = place(0, 90, 0);
      // Walking away from the player.
      Object.assign(bot, { from: nav.nearest(75, 0), node: nav.nearest(100, 0) });
      // With more to come the wave is not yet down to its last Bots.
      if (left > LAST_FEW) combat.state.sent = 1;
      for (let i = 1; i < MAX_BOTS && left > LAST_FEW; i++) combat.bots[i].dying = 0;
      for (let t = 0; t < 30; t++) {
        run(1);
        for (let i = 1; i < MAX_BOTS && left > LAST_FEW; i++) combat.bots[i].dying = 0;
      }
      return Math.hypot(bot.x, bot.z);
    };
    expect(away(1)).toBeLessThan(60);
    expect(away(LAST_FEW + 5)).toBeGreaterThan(110);
  });
});

describe('Bots after a player off the road', () => {
  /** A fight between waves with the player `north` of the road, in smoke so that no Bot can see them. */
  function hidden(north: number) {
    const world = town([], [footprint(box(300, 300, 310, 310))]);
    const game = fight(world);
    game.combat.start('easy');
    game.combat.state.pause = 1e9;
    game.sim.player.z = north;
    const smoke = game.combat.zones[0];
    Object.assign(smoke, { kind: 'smoke', active: true, x: 0, z: north, radius: 5, life: 1e9, span: 1e9 });
    const nav = createNav(world.roads, world.query);
    const bot = game.combat.bots[0];
    Object.assign(bot, { x: -40, z: 0, alive: true, health: 60, kind: 0, cooldown: 99, dying: -1 });
    Object.assign(bot, { from: -1, node: nav.nearest(-40, 0), pause: 0, seen: 0, look: 0 });
    const away = () => Math.hypot(bot.x - game.sim.player.x, bot.z - game.sim.player.z);
    /** Runs for `seconds` and returns the furthest the Bot ever turned back towards the road. */
    const walk = (seconds: number) => {
      let most = bot.z;
      let back = 0;
      for (let t = 0; t < seconds * 4; t++) {
        game.run(0.25);
        most = Math.max(most, bot.z);
        back = Math.max(back, most - bot.z);
      }
      return back;
    };
    return { ...game, bot, smoke, away, walk };
  }

  it('keeps on past the end of the road until it reaches the player', () => {
    const { bot, away, walk } = hidden(20);
    Object.assign(bot, { mode: 'alert', alertTimer: LOST_SECONDS });
    expect(walk(40)).toBeLessThan(0.1);
    expect(bot.visible).toBe(false);
    expect(away()).toBeLessThan(2.1);
  });

  it('takes to the road again when the player moves on', () => {
    const { sim, bot, smoke, away, walk } = hidden(20);
    Object.assign(bot, { mode: 'alert', alertTimer: LOST_SECONDS });
    walk(40);
    sim.player.x = smoke.x = 60;
    walk(60);
    expect(away()).toBeLessThan(2.1);
  });

  it('sends the last Bots of a wave off the road after the player', () => {
    const { combat, bot, away, walk } = hidden(50);
    Object.assign(combat.state, { status: 'fighting', wave: 1, total: 1, sent: 1 });
    bot.mode = 'patrol';
    expect(walk(60)).toBeLessThan(0.1);
    expect(bot.mode).toBe('alert');
    expect(away()).toBeLessThan(2.1);
  });
});

describe('Bot fire', () => {
  /** A Bot 20 m East that has had the player in sight long enough to shoot, and will not look again yet. */
  function aiming() {
    const game = fight(town([], [footprint(box(8, 2, 12, 8))]));
    game.combat.start('easy');
    game.combat.state.pause = 1e9;
    const bot = stand(game.combat, 20);
    Object.assign(bot, { mode: 'alert', alertTimer: LOST_SECONDS, seen: 0, look: 0 });
    game.run(2);
    expect(bot.visible).toBe(true);
    Object.assign(bot, { x: 20, z: 0, cooldown: 0, look: 10, flash: 0 });
    return { ...game, bot };
  }

  it('shoots a player it can still see', () => {
    const { bot, run } = aiming();
    run(STEP);
    expect(bot.flash).toBeGreaterThan(0);
  });

  const covers: [string, (game: ReturnType<typeof aiming>) => unknown][] = [
    [
      'smoke',
      ({ combat }) =>
        Object.assign(combat.zones[0], { kind: 'smoke', active: true, x: 10, z: 0, radius: 3, life: 9, span: 9 }),
    ],
    [
      'a Shield Wall',
      ({ combat }) =>
        Object.assign(combat.walls[0], { active: true, ax: 10, az: -2, bx: 10, bz: 2, life: 9, health: 100 }),
    ],
    ['a building', ({ sim }) => (sim.player.z = 6)],
  ];

  it.each(covers)('holds its shot when %s comes between since its last look', (_, cover) => {
    const game = aiming();
    const health = game.combat.state.health;
    cover(game);
    game.run(STEP);
    expect(game.bot.flash).toBe(0);
    expect(game.bot.visible).toBe(false);
    expect(game.combat.state.health).toBe(health);
  });
});

describe('patrol turns', () => {
  it('takes another way than the one just come, unless at a dead end', () => {
    const world = grid();
    const nav = createNav(world.roads, world.query);
    const middle = nav.nearest(0, 0);
    const from = nav.nearest(-20, 0);
    expect(nav.degree(middle)).toBe(4);
    for (let roll = 0; roll < 1; roll += 0.1) expect(nav.any(middle, roll, from)).not.toBe(from);
    const end = nav.nearest(-160, -160);
    const only = nav.any(end, 0);
    const open = new Uint8Array(nav.nodes).fill(1);
    open[only] = 0;
    // A marked-off node is passed over while there is another way.
    expect(nav.any(end, 0.5, -1, open)).not.toBe(only);
    const road = town();
    const straight = createNav(road.roads, road.query);
    const last = straight.nearest(200, 0);
    expect(straight.any(last, 0.5, straight.any(last, 0))).toBe(straight.any(last, 0));
  });
});

describe('Aim Assist off', () => {
  /** A Bot a little left of the crosshair: inside the assisted cone, outside its own body. */
  function beside() {
    const { combat, run } = fight();
    combat.start('easy');
    const bot = stand(combat, 20);
    bot.z = -0.9;
    return { combat, run, bot };
  }

  it('no longer bends a shot onto a Bot beside the crosshair', () => {
    const helped = beside();
    helped.run(1, { fire: true });
    expect(helped.bot.health).toBeLessThan(60);
    const unhelped = beside();
    unhelped.combat.state.aimAssist = false;
    unhelped.run(1, { fire: true });
    expect(unhelped.combat.state.ammo[WEAPON.m4]).toBeLessThan(WEAPONS[WEAPON.m4].magazine);
    expect(unhelped.bot.health).toBe(60);
  });

  it('reports a Bot on the crosshair only for Auto Fire, which shoots along it', () => {
    const { combat, run } = fight();
    combat.start('easy');
    combat.state.aimAssist = false;
    stand(combat, 20);
    run(0.3);
    expect(combat.state.onTarget).toBe(false);
    combat.state.autoFire = true;
    run(STEP);
    expect(combat.state.onTarget).toBe(true);
    run(0.3);
    expect(combat.state.ammo[WEAPON.m4]).toBeLessThan(WEAPONS[WEAPON.m4].magazine);
  });

  it('does not snap the Knife onto a Bot beside the crosshair', () => {
    const beside = (assist: boolean) => {
      const { combat, run } = fight();
      combat.start('easy');
      combat.state.aimAssist = assist;
      combat.state.autoFire = true;
      run(0.5, { weapon: WEAPON.knife });
      const bot = stand(combat, 1.5);
      bot.z = -0.6;
      run(STEP);
      return combat.state.onTarget;
    };
    expect(beside(true)).toBe(true);
    expect(beside(false)).toBe(false);
  });

  it('still lands the Knife', () => {
    const { combat, run } = fight();
    combat.start('easy');
    combat.state.aimAssist = false;
    const bot = stand(combat, 1.8);
    run(0.5, { weapon: WEAPON.knife });
    run(0.2, { fire: true });
    expect(bot.health).toBeLessThan(60);
  });
});

describe('Holstered Weapon', () => {
  function holstered() {
    const game = fight();
    game.combat.start('easy');
    game.run(STEP, { actions: ACTION.holster });
    expect(game.combat.state.holstered).toBe(true);
    return game;
  }

  it('is stowed and drawn by the holster command, and by choosing a Weapon', () => {
    const { combat, run } = holstered();
    run(STEP, { actions: ACTION.holster });
    expect(combat.state.holstered).toBe(false);
    run(STEP, { actions: ACTION.holster });
    run(STEP, { weapon: WEAPON.pistol });
    expect(combat.state).toMatchObject({ holstered: false, weapon: WEAPON.pistol });
    run(STEP, { actions: ACTION.holster });
    run(STEP, { actions: ACTION.swap });
    expect(combat.state).toMatchObject({ holstered: false, weapon: WEAPON.m4 });
  });

  it('lets the player run 15 % faster, standing only', () => {
    const walk = (actions: number) => {
      const { sim, run } = holstered();
      run(STEP, { actions });
      sim.place({ x: 0, z: 0, yaw: -Math.PI / 2 });
      run(STEP);
      const from = sim.player.x;
      run(1, { forward: 1 });
      return { metres: sim.player.x - from, pace: sim.player.pace };
    };
    const armed = walk(ACTION.holster);
    const free = walk(0);
    expect(armed.pace).toBe(1);
    expect(free.pace).toBe(HOLSTER_PACE);
    expect(free.metres / armed.metres).toBeCloseTo(1.15);
    expect(walk(ACTION.crouch).pace).toBe(0.55);
    expect(walk(ACTION.prone).pace).toBe(0.25);
  });

  it('gives no extra pace while healing', () => {
    const { combat, sim, run } = holstered();
    combat.state.health = 50;
    run(STEP, { actions: ACTION.medkit });
    expect(combat.state.healing).toBeGreaterThan(0);
    run(STEP);
    expect(combat.state.holstered).toBe(true);
    expect(sim.player.pace).toBe(0.55);
  });

  it('never fires by itself', () => {
    const { combat, run } = holstered();
    combat.state.autoFire = true;
    stand(combat, 20);
    run(1);
    expect(combat.state.onTarget).toBe(false);
    expect(combat.state.ammo[WEAPON.m4]).toBe(WEAPONS[WEAPON.m4].magazine);
  });

  it('is drawn by Fire, which shoots once it is up', () => {
    const { combat, run } = holstered();
    run(STEP, { fire: true });
    expect(combat.state.holstered).toBe(false);
    expect(combat.state.ammo[WEAPON.m4]).toBe(WEAPONS[WEAPON.m4].magazine);
    run(0.5, { fire: true });
    expect(combat.state.ammo[WEAPON.m4]).toBeLessThan(WEAPONS[WEAPON.m4].magazine);
  });

  it('is drawn by Scope, Reload and Throw, which then act as usual', () => {
    const { combat, run } = holstered();
    run(STEP, { actions: ACTION.scope });
    expect(combat.state).toMatchObject({ holstered: false, scoped: true });
    // Stowing it again stops aiming.
    run(STEP, { actions: ACTION.holster });
    expect(combat.state).toMatchObject({ holstered: true, scoped: false });
    combat.state.ammo[WEAPON.m4] = 3;
    run(STEP, { actions: ACTION.reload });
    expect(combat.state.holstered).toBe(false);
    expect(combat.state.reloading).toBeGreaterThan(0);
    run(STEP, { actions: ACTION.holster });
    expect(combat.state.reloading).toBe(0);
    const frags = combat.state.throws[0];
    run(STEP, { actions: ACTION.throw });
    expect(combat.state.holstered).toBe(false);
    expect(combat.state.throws[0]).toBe(frags - 1);
  });

  it('is in hand again in a new fight', () => {
    const { combat } = holstered();
    combat.start('easy');
    expect(combat.state.holstered).toBe(false);
  });
});

describe('what the health bars see', () => {
  const screens: [string, (combat: ReturnType<typeof fight>['combat']) => unknown][] = [
    [
      'smoke',
      (combat) =>
        Object.assign(combat.zones[0], { kind: 'smoke', active: true, x: 10, z: 0, radius: 3, life: 9, span: 9 }),
    ],
    [
      'a Shield Wall',
      (combat) => Object.assign(combat.walls[0], { active: true, ax: 10, az: -2, bx: 10, bz: 2, life: 9, health: 100 }),
    ],
  ];

  it.each(screens)('does not look through %s', (_, put) => {
    const { combat } = fight();
    const bot = stand(combat, 20);
    expect(combat.seen(0, EYE_HEIGHT, 0, bot)).toBe(true);
    put(combat);
    expect(combat.seen(0, EYE_HEIGHT, 0, bot)).toBe(false);
  });

  it('does not look through a building', () => {
    const { combat } = fight(town([], [footprint(box(8, -3, 12, 3))]));
    expect(combat.seen(0, EYE_HEIGHT, 0, stand(combat, 20))).toBe(false);
  });
});
