import { describe, expect, it, vi } from 'vitest';
import { createCombat, PLAYER_HEALTH, seeded } from '../../src/sim/combat.ts';
import { createIntent, type Intent } from '../../src/sim/intent.ts';
import { createSim, STEP } from '../../src/sim/sim-loop.ts';
import {
  BLEED_SECONDS,
  MATE_HEALTH,
  OPERATORS,
  REVIVE_HEALTH,
  REVIVE_REACH,
  squadFor,
  type OperatorId,
} from '../../src/sim/squad.ts';
import { WEAPON, WEAPONS, type Difficulty } from '../../src/sim/weapons.ts';
import type { Point } from '../../src/geo/projection.ts';
import { buildRoadGraph, markBlocked, roadWays } from '../../tools/map-builder/roads.ts';
import { box, footprint, osmWay, worldOf } from './support.ts';

/** A straight road 400 m long through the origin, East to West, with nothing in the way. */
function town() {
  const { query } = worldOf([footprint(box(-5, 40, 5, 50))]);
  const points: Point[] = [
    [-200, 0],
    [200, 0],
  ];
  const graph = buildRoadGraph(roadWays([osmWay(1, points, { highway: 'residential' })]));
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
  return { query, roads, sites: [], buildings: [] };
}

/** The player at the origin facing East, with a squad, held in the first break so no wave comes. */
function fight(
  squad: readonly OperatorId[] = squadFor('john'),
  difficulty: Difficulty = 'easy',
  onBledOut?: (id: OperatorId) => void,
) {
  const world = town();
  const combat = createCombat(world, world.query, seeded(1));
  const intent = createIntent();
  const sim = createSim(world.query, { x: 0, z: 0, yaw: -Math.PI / 2 }, (frame, dt) => {
    combat.command(frame);
    combat.step(sim.player, frame, dt);
    combat.events.clear();
  });
  combat.start(difficulty, { squad, around: sim.player, onBledOut });
  combat.state.pause = 1e3;
  const run = (seconds: number, part: Partial<Intent> = {}) => {
    Object.assign(intent, createIntent(), part);
    for (let k = 0; k < Math.round(seconds / STEP); k++) sim.run(1, intent);
  };
  const active = () => combat.squad.filter((mate) => mate.active);
  return { world, combat, sim, run, active };
}

const away = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Bot 0 standing at (x, z), holding its fire unless `cooldown` says. */
function bot(combat: ReturnType<typeof fight>['combat'], x: number, z: number, health = 60, cooldown = 99) {
  const it = combat.bots[0];
  Object.assign(it, { x, z, alive: true, health, kind: 0, cooldown, node: 0, dying: -1, prey: -1 });
  return it;
}

describe('the Squad', () => {
  it('brings the three Playable Characters not picked, off the line of fire', () => {
    for (const player of OPERATORS) {
      const { sim, world, active } = fight(squadFor(player));
      expect(active().map((m) => m.id)).toEqual(OPERATORS.filter((id) => id !== player));
      for (const mate of active()) {
        expect(world.query.isBlocked(mate.x, mate.z, 0.4)).toBe(false);
        expect(away(mate, sim.player)).toBeLessThan(6);
        // The player faces East: no one stands close ahead of or behind the eye.
        expect(Math.abs(mate.z - sim.player.z)).toBeGreaterThan(1.4);
      }
    }
  });

  it('adds a squadmate to a battle under way, once, while there is a place', () => {
    const { combat, sim, run, active } = fight(['john', 'peter']);
    run(1);
    expect(combat.addSquadmate('dedee', sim.player)).toBe(true);
    expect(active().map((m) => m.id)).toEqual(['john', 'peter', 'dedee']);
    expect(combat.addSquadmate('dedee', sim.player)).toBe(false);
    expect(combat.addSquadmate('samuel', sim.player)).toBe(false);
    combat.stop();
    expect(active()).toEqual([]);
    expect(combat.addSquadmate('dedee', sim.player)).toBe(false);
  });

  it('starts without one unless asked, as plain Wave Survival does', () => {
    const { combat, active } = fight();
    combat.start('easy');
    expect(active()).toEqual([]);
  });

  it('keeps up with the player and stays clear of the aim', () => {
    const { sim, run, active } = fight();
    run(6, { forward: 1 });
    for (const mate of active()) {
      expect(away(mate, sim.player)).toBeLessThan(10);
      expect(Math.abs(mate.z - sim.player.z)).toBeGreaterThan(1.2);
    }
  });

  it.each([
    ['easy', 20],
    ['normal', 20],
    ['hard', 15],
  ] as const)('on %s, a DOWN squadmate bleeds out in %i seconds', (difficulty, seconds) => {
    expect(BLEED_SECONDS[difficulty]).toBe(seconds);
    const onBledOut = vi.fn();
    const { combat, run } = fight(squadFor('john'), difficulty, onBledOut);
    combat.damageSquadmate(0, 1000);
    const mate = combat.squad[0];
    expect(mate).toMatchObject({ down: true, health: 0, lost: false });
    run(seconds - 0.2);
    expect(mate.lost).toBe(false);
    run(0.4);
    expect(mate.lost).toBe(true);
    expect(onBledOut).toHaveBeenCalledExactlyOnceWith('peter');
    run(1);
    expect(onBledOut).toHaveBeenCalledTimes(1);
  });

  it('revives at 60 health after REVIVE is held for 3 seconds beside it', () => {
    const { combat, run } = fight();
    const mate = combat.squad[1];
    combat.damageSquadmate(1, 1000);
    Object.assign(mate, { x: REVIVE_REACH + 0.3, z: 0 });
    run(STEP, { revive: true });
    expect(combat.state.revivable).toBe(-1);
    Object.assign(mate, { x: 0, z: 2 });
    run(STEP);
    expect(combat.state.revivable).toBe(1);
    const left = mate.bleed;
    run(1.5, { revive: true });
    // The bleed-out waits while hands are on the wound.
    expect(mate.bleed).toBe(left);
    expect(mate.revive).toBeCloseTo(1.5, 1);
    run(0.5);
    expect(mate.revive).toBe(0);
    expect(mate.bleed).toBeLessThan(left);
    run(3.05, { revive: true });
    expect(mate).toMatchObject({ down: false, health: REVIVE_HEALTH });
    expect(combat.state.revives).toBe(1);
    expect(combat.state.revivable).toBe(-1);
  });

  it('holds the player’s fire while reviving', () => {
    const { combat, run } = fight();
    combat.damageSquadmate(0, 1000);
    Object.assign(combat.squad[0], { x: 0, z: -2 });
    run(STEP);
    run(0.5, { revive: true, fire: true });
    expect(combat.state.ammo[WEAPON.m4]).toBe(WEAPONS[WEAPON.m4].magazine);
    Object.assign(combat.squad[0], { x: 0, z: -20 });
    run(0.5, { revive: true, fire: true });
    expect(combat.state.ammo[WEAPON.m4]).toBeLessThan(WEAPONS[WEAPON.m4].magazine);
  });

  it('is never hurt by the player', () => {
    const { combat, run } = fight();
    Object.assign(combat.squad[0], { x: 6, z: 0 });
    run(1, { fire: true });
    expect(combat.squad[0].health).toBe(MATE_HEALTH);
  });

  it('shoots the Bots it sees, without scoring for the player', () => {
    const { combat, run } = fight();
    const enemy = bot(combat, 20, 0);
    run(8);
    expect(enemy.alive).toBe(false);
    expect(combat.state.squadKills).toBe(1);
    expect(combat.state.kills).toBe(0);
    expect(combat.state.score).toBe(0);
  });

  it('is shot at by Bots nearer to it than to the player', () => {
    const { combat, run, active } = fight();
    const enemy = bot(combat, 2.2, -14, 1e6, 0);
    let least = MATE_HEALTH;
    let chosen = false;
    for (let t = 0; t < 100; t++) {
      run(0.1);
      combat.state.health = PLAYER_HEALTH;
      chosen ||= enemy.prey >= 0;
      least = Math.min(least, ...active().map((m) => m.health));
    }
    expect(chosen).toBe(true);
    expect(least).toBeLessThan(MATE_HEALTH);
  });

  it('draws fire from every third Bot even when the player is as near', () => {
    const { combat, run } = fight();
    Object.assign(combat.bots[1], { x: 18, z: 0, alive: true, health: 1e6, kind: 0, cooldown: 99, node: 0, dying: -1 });
    let chosen = false;
    for (let t = 0; t < 30; t++) {
      run(0.1);
      chosen ||= combat.bots[1].prey >= 0;
    }
    expect(chosen).toBe(true);
  });

  it('gets back the ones who bled out as a new wave starts', () => {
    const { combat, run } = fight();
    combat.damageSquadmate(2, 1000);
    run(BLEED_SECONDS.easy + 0.5);
    expect(combat.squad[2].lost).toBe(true);
    combat.state.pause = 0.1;
    run(0.3);
    expect(combat.squad[2]).toMatchObject({ lost: false, down: false, health: MATE_HEALTH });
  });

  it('is cleared and set afresh by a new battle', () => {
    const { combat, sim, run } = fight();
    combat.damageSquadmate(0, 1000);
    run(1);
    combat.stop();
    expect(combat.squad.some((m) => m.active)).toBe(false);
    combat.start('easy', { squad: squadFor('dedee'), around: sim.player });
    expect(combat.squad.map((m) => [m.id, m.down, m.health])).toEqual([
      ['john', false, 100],
      ['peter', false, 100],
      ['samuel', false, 100],
    ]);
    expect(combat.state.revives).toBe(0);
  });
});
