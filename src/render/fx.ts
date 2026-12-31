/**
 * Everything small that moves in Wave Survival: throwables, shells, shield walls, loot, the enemy jet in
 * one solid mesh; tracers, blasts, fire, smoke and target rings in one see-through mesh.
 */
import { Color, CustomBlending, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, Vector3 } from 'three';
import type { Combat, Pickup, Projectile, ProjectileKind } from '../sim/combat';
import { EVENT, type CombatEvent } from '../sim/events';
import { RAID, WEAPONS } from '../sim/weapons';
import { createBatch } from './batch';
import { FLAME_VERTICES, MUZZLE_CORE, MUZZLE_FLAME, MUZZLE_TIP, muzzleFlame } from './muzzle-flame';

const c = (hex: number) => new Color(hex);
const TRACER = c(0xffa630);
const ENEMY_TRACER = c(0xff5a1f);
const FLASH = c(0xffc040);
const BLAST = c(0xff7a14);
const IMPACT = c(0xffa128);
const SPARK = c(0xffffff);
const BLOOD = c(0xff3a2a);
const FLAME = c(0xff6a14);
const SMOKE = c(0x8f9396);
const RING = c(0xff2f1f);
const AIM = c(0xffc21f);
const ICE = c(0x8fd4e8);
const ICE_TOP = c(0x4d93b5);
const GREEN = c(0x39522c);
const GREY = c(0x6d7175);
const DARK = c(0x2b2d30);
const BOTTLE = c(0x7a4a1e);
const WHITE = c(0xe8e8e4);
const RED = c(0xc8261c);
const BLUE = c(0x2a5a9e);
const OLIVE = c(0x6b6a2e);
const YELLOW = c(0xe4b320);
const DUST = c(0xc2a07a);
/**
 * How much brighter HD 3D draws the colours of things that give off light. Kept low: the tone mapping turns
 * anything far brighter than white into white.
 */
const HD_GAIN = new Map([
  [TRACER, 1.3],
  [ENEMY_TRACER, 1.4],
  [FLASH, 1.3],
  [BLAST, 1.1],
  [IMPACT, 1.3],
  [SPARK, 1.2],
  [FLAME, 1.1],
  [MUZZLE_CORE, 1.6],
  [MUZZLE_FLAME, 1.2],
  [MUZZLE_TIP, 1],
]);
/** Seconds a muzzle flash shows. */
const MUZZLE_SECONDS = 0.06;

/** The models HD 3D draws for some of the things in flight. */
export interface Thrown {
  has(kind: ProjectileKind): boolean;
  draw(projectiles: readonly Projectile[], clock: number): void;
}

/** The loot models HD 3D draws in place of the boxes, for the kinds it has. */
export interface Loot {
  has(kind: Pickup['kind']): boolean;
  draw(pickups: readonly Pickup[], clock: number): void;
}

/** Aircraft models HD 3D draws; each place is `undefined` while there is none, and `turn` is about y. */
export interface Aircraft {
  jet?: (place: { x: number; y: number; z: number; turn: number } | undefined) => void;
  uav?: (place: { x: number; y: number; z: number; turn: number } | undefined) => void;
}

/** The scouting UAV circles the player this far out and high, metres, and this fast, radians a second. */
const UAV_ORBIT = { radius: 22, height: 11, speed: 0.55 };
/** The rotors of the boxes that stand in for the UAV, one at each corner. */
const ROTORS = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

const GOLDEN = (1 + Math.sqrt(5)) / 2;
// prettier-ignore
const ICO = [
  -1, GOLDEN, 0, 1, GOLDEN, 0, -1, -GOLDEN, 0, 1, -GOLDEN, 0,
  0, -1, GOLDEN, 0, 1, GOLDEN, 0, -1, -GOLDEN, 0, 1, -GOLDEN,
  GOLDEN, 0, -1, GOLDEN, 0, 1, -GOLDEN, 0, -1, -GOLDEN, 0, 1,
].map((v) => v / Math.hypot(1, GOLDEN));
// prettier-ignore
const FACES = [
  0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
  3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
];

const pool = <T>(size: number, make: () => T): T[] => Array.from({ length: size }, make);

export function createFx() {
  const solid = createBatch(1600, new MeshBasicMaterial({ vertexColors: true }));
  // Premultiplied colours: alpha 0 adds light, alpha above 0 covers what is behind.
  const seeThrough = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  seeThrough.side = 2;
  const glow = createBatch(3200, seeThrough);

  const tracers = pool(48, () => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, life: 0, enemy: false }));
  const blasts = pool(14, () => ({ x: 0, y: 0, z: 0, radius: 0, life: 0 }));
  const sparks = pool(24, () => ({ x: 0, y: 0, z: 0, life: 0, size: 0, colour: SPARK }));
  const muzzles = pool(16, () => ({ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, size: 0, roll: 0, life: 0 }));
  /** Dust where bullets and blasts strike, in HD 3D only. */
  const puffs = pool(24, () => ({ x: 0, y: 0, z: 0, life: 0, size: 0 }));
  let nextPuff = 0;
  /** Whether HD 3D draws: hot colours brighter, and dust where things strike. */
  let hd = false;
  let drawWalls: ((walls: Combat['walls']) => void) | undefined;
  let thrown: Thrown | undefined;
  let loot: Loot | undefined;
  let aircraft: Aircraft = {};
  /** Where the muzzle of the player's Weapon is on screen, if HD 3D knows. */
  let muzzleAt: ((third: boolean, out: Vector3) => boolean) | undefined;
  const tip = new Vector3();
  const boost = (colour: Color) => (hd ? (HD_GAIN.get(colour) ?? 1) : 1);
  const jet = { time: -1, x: 0, z: 0, hx: 1, hz: 0 };
  /** Where the jet or the UAV is drawn, filled for each in turn. */
  const craft = { x: 0, y: 0, z: 0, turn: 0 };
  const placeAt = (x: number, y: number, z: number, turn: number) => {
    craft.x = x;
    craft.y = y;
    craft.z = z;
    craft.turn = turn;
    return craft;
  };
  let nextTracer = 0;
  let nextBlast = 0;
  let nextSpark = 0;
  let nextMuzzle = 0;
  let clock = 0;
  const eye = { x: 0, y: 0, z: 0, yaw: 0 };
  /** Whether the player's shots are drawn from a muzzle in view, not from just below the eye. */
  let third = false;

  function spark(x: number, y: number, z: number, size: number, colour: Color) {
    const s = sparks[nextSpark++ % sparks.length];
    s.x = x;
    s.y = y;
    s.z = z;
    s.size = size;
    s.colour = colour;
    s.life = 0.15;
  }

  function muzzle(x: number, y: number, z: number, dx: number, dy: number, dz: number, size: number) {
    // A shotgun's pellets leave together: one flash for them all.
    const last = muzzles[(nextMuzzle + muzzles.length - 1) % muzzles.length];
    if (last.life === MUZZLE_SECONDS && last.x === x && last.z === z) return;
    const m = muzzles[nextMuzzle++ % muzzles.length];
    m.x = x;
    m.y = y;
    m.z = z;
    m.dx = dx;
    m.dy = dy;
    m.dz = dz;
    m.size = size;
    m.roll = nextMuzzle * 1.9;
    m.life = MUZZLE_SECONDS;
  }

  function puff(x: number, y: number, z: number, size: number) {
    if (!hd) return;
    const p = puffs[nextPuff++ % puffs.length];
    p.x = x;
    p.y = y;
    p.z = z;
    p.size = size;
    p.life = 0.5;
  }

  function event(e: CombatEvent) {
    if (e.type === EVENT.shot || e.type === EVENT.enemyShot || e.type === EVENT.allyShot) {
      const enemy = e.type === EVENT.enemyShot;
      const mine = e.type === EVENT.shot;
      // Mortar and rocket shots have no tracer.
      if (mine && WEAPONS[e.value].kind !== 'bullet') return;
      const t = tracers[nextTracer++ % tracers.length];
      let dx = e.tx - e.x;
      let dy = e.ty - e.y;
      let dz = e.tz - e.z;
      const length = Math.hypot(dx, dy, dz) || 1;
      dx /= length;
      dy /= length;
      dz /= length;
      // In first person the player's bullets leave the gun, a little right of and below the eye.
      const offset = mine && !third;
      const right = offset ? 0.16 : 0;
      const ahead = offset ? Math.min(0.9, length) : 0;
      const barrel = mine && muzzleAt?.(third, tip);
      t.x = barrel ? tip.x : e.x - dz * right + dx * ahead;
      t.y = barrel ? tip.y : e.y + dy * ahead;
      t.z = barrel ? tip.z : e.z + dx * right + dz * ahead;
      t.tx = e.tx;
      t.ty = e.ty;
      t.tz = e.tz;
      t.enemy = enemy;
      t.life = 0.07;
      if (mine && length < WEAPONS[e.value].range - 0.5) {
        spark(e.tx, e.ty, e.tz, 0.07, IMPACT);
        puff(e.tx, e.ty, e.tz, 0.22);
      }
      // Muzzle flashes of Bots and the Squad, and of the player's own gun when it is in view.
      if (!mine) muzzle(e.x, e.y, e.z, dx, dy, dz, 0.2);
      else if (third) muzzle(barrel ? tip.x : e.x, barrel ? tip.y : e.y, barrel ? tip.z : e.z, dx, dy, dz, 0.15);
    } else if (e.type === EVENT.hit) spark(e.x, e.y, e.z, 0.16, BLOOD);
    else if (e.type === EVENT.headshot) spark(e.x, e.y, e.z, 0.28, BLOOD);
    else if (e.type === EVENT.kill) spark(e.x, e.y, e.z, 0.45, BLOOD);
    else if (e.type === EVENT.pickup) spark(e.x, e.y, e.z, 0.6, SPARK);
    else if (e.type === EVENT.explosion) {
      const b = blasts[nextBlast++ % blasts.length];
      b.x = e.x;
      b.y = e.y;
      b.z = e.z;
      b.radius = e.value;
      b.life = 0.45;
      puff(e.x, e.y + 0.2, e.z, e.value * 0.45);
    } else if (e.type === EVENT.incoming) {
      jet.time = 0;
      jet.x = e.x;
      jet.z = e.z;
      const heading = (e.x * 7.3 + e.z * 3.1) % (Math.PI * 2);
      jet.hx = Math.cos(heading);
      jet.hz = Math.sin(heading);
    }
  }

  /** An icosahedron, lumpy by `lump`, in one premultiplied colour. */
  function ball(
    x: number,
    y: number,
    z: number,
    radius: number,
    colour: Color,
    light: number,
    alpha: number,
    lump: number,
  ) {
    if (!glow.room(12)) return;
    light *= boost(colour);
    let first = -1;
    for (let i = 0; i < 12; i++) {
      const r = radius * (1 - lump + lump * (((i * 7) % 12) / 6));
      const v = glow.vertex(
        x + ICO[i * 3] * r,
        y + ICO[i * 3 + 1] * r,
        z + ICO[i * 3 + 2] * r,
        colour.r * light,
        colour.g * light,
        colour.b * light,
        alpha,
      );
      if (first < 0) first = v;
    }
    for (let i = 0; i < FACES.length; i += 3)
      glow.triangle(first + FACES[i], first + FACES[i + 1], first + FACES[i + 2]);
  }

  // prettier-ignore
  function quad(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    colour: Color, light: number, alpha = 0,
  ) {
    if (!glow.room(4)) return;
    light *= boost(colour);
    const r = colour.r * light;
    const g = colour.g * light;
    const b = colour.b * light;
    const first = glow.vertex(ax, ay, az, r, g, b, alpha);
    glow.vertex(bx, by, bz, r, g, b, alpha);
    glow.vertex(cx, cy, cz, r, g, b, alpha);
    glow.vertex(dx, dy, dz, r, g, b, alpha);
    glow.triangle(first, first + 1, first + 2);
    glow.triangle(first, first + 2, first + 3);
  }

  /** One vertex of a muzzle flame, premultiplied for the see-through mesh. */
  function flameVertex(x: number, y: number, z: number, colour: Color, alpha: number) {
    const k = boost(colour) * alpha;
    return glow.vertex(x, y, z, colour.r * k, colour.g * k, colour.b * k, alpha);
  }

  function streak(t: (typeof tracers)[number]) {
    const dx = t.tx - t.x;
    const dy = t.ty - t.y;
    const dz = t.tz - t.z;
    const vx = t.x - eye.x;
    const vy = t.y - eye.y;
    const vz = t.z - eye.z;
    let sx = dy * vz - dz * vy;
    let sy = dz * vx - dx * vz;
    let sz = dx * vy - dy * vx;
    const length = Math.hypot(sx, sy, sz) || 1;
    const width = t.enemy ? 0.025 : 0.012;
    sx = (sx / length) * width;
    sy = (sy / length) * width;
    sz = (sz / length) * width;
    const colour = t.enemy ? ENEMY_TRACER : TRACER;
    quad(
      t.x - sx,
      t.y - sy,
      t.z - sz,
      t.tx - sx,
      t.ty - sy,
      t.tz - sz,
      t.tx + sx,
      t.ty + sy,
      t.tz + sz,
      t.x + sx,
      t.y + sy,
      t.z + sz,
      colour,
      0.9,
      0.6,
    );
  }

  function ring(x: number, z: number, radius: number, colour: Color, light: number) {
    const sides = 28;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const b = ((i + 0.7) / sides) * Math.PI * 2;
      const inner = radius - 0.35;
      quad(
        x + Math.cos(a) * inner,
        0.06,
        z + Math.sin(a) * inner,
        x + Math.cos(a) * radius,
        0.06,
        z + Math.sin(a) * radius,
        x + Math.cos(b) * radius,
        0.06,
        z + Math.sin(b) * radius,
        x + Math.cos(b) * inner,
        0.06,
        z + Math.sin(b) * inner,
        colour,
        light,
      );
    }
  }

  /** A card facing the camera's heading. */
  function card(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    colour: Color,
    light: number,
    alpha: number,
  ) {
    const rx = (Math.cos(eye.yaw) * w) / 2;
    const rz = (-Math.sin(eye.yaw) * w) / 2;
    quad(
      x - rx,
      y - h / 2,
      z - rz,
      x + rx,
      y - h / 2,
      z + rz,
      x + rx * 0.3,
      y + h / 2,
      z + rz * 0.3,
      x - rx * 0.3,
      y + h / 2,
      z - rz * 0.3,
      colour,
      light,
      alpha,
    );
  }

  function things(combat: Combat) {
    drawWalls?.(combat.walls);
    thrown?.draw(combat.projectiles, clock);
    loot?.draw(combat.pickups, clock);
    for (const w of combat.walls) {
      if (!w.active || drawWalls) continue;
      const dx = w.bx - w.ax;
      const dz = w.bz - w.az;
      const length = Math.hypot(dx, dz);
      const yaw = Math.atan2(-dz, dx);
      for (let k = 0; k < 3; k++) {
        const s = (k + 0.5) / 3;
        const h = k === 1 ? 0.97 : 0.92;
        solid.box(w.ax + dx * s, h, w.az + dz * s, length / 6 - 0.02, h, 0.09, yaw, ICE);
        solid.box(w.ax + dx * s, h * 2, w.az + dz * s, length / 6, 0.05, 0.12, yaw, ICE_TOP);
      }
    }
    for (const p of combat.pickups) {
      if (!p.active) continue;
      const y = 0.45 + Math.sin(clock * 3 + p.x) * 0.08;
      const yaw = clock * 1.6;
      // A glint that circles the loot, to catch the eye.
      if (Math.sin(clock * 5 + p.x * 3) > 0.6) {
        ball(p.x + Math.cos(clock * 2.3) * 0.3, y + 0.2, p.z + Math.sin(clock * 2.3) * 0.3, 0.025, SPARK, 1, 0, 0);
      }
      if (loot?.has(p.kind)) continue;
      if (p.kind === 'health') {
        solid.box(p.x, y, p.z, 0.22, 0.16, 0.14, yaw, WHITE);
        solid.box(p.x, y, p.z, 0.05, 0.12, 0.15, yaw, RED);
        solid.box(p.x, y, p.z, 0.12, 0.045, 0.151, yaw, RED);
      } else if (p.kind === 'armor') {
        solid.box(p.x, y, p.z, 0.18, 0.22, 0.09, yaw, BLUE);
        solid.box(p.x, y + 0.05, p.z, 0.19, 0.04, 0.095, yaw, WHITE);
      } else {
        solid.box(p.x, y, p.z, 0.24, 0.14, 0.13, yaw, OLIVE);
        solid.box(p.x, y, p.z, 0.245, 0.03, 0.135, yaw, YELLOW);
      }
    }
    for (const p of combat.projectiles) {
      if (!p.active) continue;
      if (p.kind === 'shell') {
        const falling = p.vx === 0 && p.vz === 0;
        const y = falling ? 0.5 + p.life * 40 : 2 + 30 * Math.sin(Math.PI * Math.min(1, 1 - p.life / p.span));
        solid.box(p.x, y, p.z, 0.1, 0.3, 0.1, 0, DARK);
      } else if (p.kind === 'rocket') {
        const yaw = Math.atan2(-p.vx, -p.vz);
        solid.box(p.x, p.y, p.z, 0.05, 0.05, 0.25, yaw, GREEN);
        ball(p.x - p.vx * 0.006, p.y - p.vy * 0.006, p.z - p.vz * 0.006, 0.18, FLAME, 1, 0, 0.3);
      } else if (p.kind === 'molotov') {
        if (!thrown?.has(p.kind)) solid.box(p.x, p.y, p.z, 0.045, 0.11, 0.045, clock * 9, BOTTLE);
        ball(p.x, p.y + 0.16, p.z, 0.09, FLAME, 1, 0, 0.3);
      } else {
        if (!thrown?.has(p.kind)) {
          solid.box(p.x, p.y, p.z, 0.06, 0.08, 0.06, clock * 9, p.kind === 'frag' ? GREEN : GREY);
        }
        // A smoke grenade already trails a thread of its smoke.
        if (p.kind === 'smoke') {
          for (let k = 1; k <= 3; k++) {
            const back = k * 0.03;
            const y = p.y - p.vy * back + k * 0.04;
            ball(p.x - p.vx * back, y, p.z - p.vz * back, 0.05 + k * 0.03, SMOKE, 0.4, 0.4, 0.2);
          }
        }
      }
    }
  }

  function areas(combat: Combat) {
    for (const zone of combat.zones) {
      if (!zone.active) continue;
      const fade = Math.min(1, zone.life / 1.5, (zone.span - zone.life) * 4);
      if (zone.kind === 'fire') {
        for (let k = 0; k < 18; k++) {
          const a = k * 2.4;
          const r = zone.radius * Math.sqrt((k + 0.5) / 18);
          const h = 0.45 + 0.5 * Math.abs(Math.sin(clock * 7 + k * 1.7));
          const x = zone.x + Math.cos(a) * r;
          card(x, h / 2, zone.z + Math.sin(a) * r, 0.55, h, FLAME, 0.7 * fade, 0.5 * fade);
        }
        ring(zone.x, zone.z, zone.radius, FLAME, 0.6 * fade);
      } else {
        for (let k = 0; k < 7; k++) {
          const a = k * 2.4 + clock * 0.15;
          const r = k ? zone.radius * 0.55 : 0;
          const alpha = 0.55 * fade;
          ball(
            zone.x + Math.cos(a) * r,
            1.2 + (k % 3) * 0.35,
            zone.z + Math.sin(a) * r,
            zone.radius * 0.45,
            SMOKE,
            alpha,
            alpha,
            0.2,
          );
        }
      }
    }
  }

  /** The enemy jet's pass over its target, nose first. */
  function flyJet(seconds: number) {
    if (jet.time < 0) return;
    jet.time += seconds;
    const along = -240 + jet.time * 115;
    const px = jet.x + jet.hx * along;
    const pz = jet.z + jet.hz * along;
    const done = jet.time > 4.5;
    if (done) jet.time = -1;
    if (aircraft.jet) {
      // The model's nose is towards +x.
      aircraft.jet(done ? undefined : placeAt(px, 55, pz, Math.atan2(-jet.hz, jet.hx)));
    } else {
      const turn = Math.atan2(-jet.hx, -jet.hz);
      solid.box(px, 55, pz, 0.8, 0.7, 7, turn, GREY);
      solid.box(px, 55, pz, 8, 0.12, 1.4, turn, GREY);
      solid.box(px - jet.hx * 6, 55, pz - jet.hz * 6, 3, 0.1, 0.8, turn, DARK);
      solid.box(px - jet.hx * 6.4, 56.6, pz - jet.hz * 6.4, 0.1, 1.4, 0.8, turn, DARK);
    }
    ball(px - jet.hx * 7.6, 55.8, pz - jet.hz * 7.6, 0.9, FLAME, 1, 0, 0.3);
  }

  return {
    meshes: [solid.mesh, glow.mesh],
    event,
    from(behind: boolean) {
      third = behind;
    },
    /** For HD 3D: brighter fire that blooms, and dust where things strike. */
    enrich() {
      hd = true;
    },
    /** Draws the shield walls instead of the boxes here; called each frame with all of them. */
    useWalls(draw: (walls: Combat['walls']) => void) {
      drawWalls = draw;
    },
    /** Draws what `models` has in flight in place of the boxes here. */
    useThrown(models: Thrown) {
      thrown = models;
    },
    /** Draws what `models` has lying about in place of the boxes here. */
    useLoot(models: Loot) {
      loot = models;
    },
    /** Draws the jet and UAV that `models` has in place of the boxes here. */
    useAircraft(models: Aircraft) {
      aircraft = models;
    },
    /** Starts the player's tracers, and in third person the flash, at the muzzle `source` finds. */
    useMuzzle(source: (third: boolean, out: Vector3) => boolean) {
      muzzleAt = source;
    },
    reset() {
      for (const list of [tracers, blasts, sparks, muzzles, puffs]) for (const item of list) item.life = 0;
      jet.time = -1;
      aircraft.jet?.(undefined);
      aircraft.uav?.(undefined);
    },
    update(combat: Combat, seconds: number, x: number, y: number, z: number, yaw: number) {
      clock += seconds;
      eye.x = x;
      eye.y = y;
      eye.z = z;
      eye.yaw = yaw;
      solid.begin();
      glow.begin();
      things(combat);
      areas(combat);
      const { state } = combat;
      flyJet(seconds);
      if (state.uav > 0 && state.status !== 'over') {
        const a = clock * UAV_ORBIT.speed;
        const ux = eye.x + Math.cos(a) * UAV_ORBIT.radius;
        const uz = eye.z + Math.sin(a) * UAV_ORBIT.radius;
        // Nose along the circle.
        const turn = -a - Math.PI / 2;
        if (aircraft.uav) aircraft.uav(placeAt(ux, UAV_ORBIT.height, uz, turn));
        else {
          solid.box(ux, UAV_ORBIT.height, uz, 0.45, 0.12, 0.18, turn, DARK);
          for (const [i, j] of ROTORS) {
            solid.box(ux + i * 0.45, UAV_ORBIT.height + 0.14, uz + j * 0.45, 0.25, 0.015, 0.05, clock * 30, GREY);
          }
        }
      } else aircraft.uav?.(undefined);
      if (state.raid.warning > 0) {
        const pulse = 0.55 + 0.45 * Math.sin(clock * 12);
        ring(state.raid.x, state.raid.z, RAID.scatter / 2 + RAID.blast * 0.6, RING, pulse);
        ring(state.raid.x, state.raid.z, (state.raid.warning / RAID.warning) * 8, RING, pulse);
      }
      const weapon = WEAPONS[state.weapon];
      if (weapon.kind === 'mortar' && !state.holstered && state.status !== 'over')
        ring(state.mortar.x, state.mortar.z, weapon.blast * 0.6, AIM, 0.8);
      for (const t of tracers) {
        if (t.life <= 0) continue;
        t.life -= seconds;
        streak(t);
      }
      for (const b of blasts) {
        if (b.life <= 0) continue;
        b.life -= seconds;
        const age = 1 - Math.max(0, b.life) / 0.45;
        const fire = 1 - age;
        ball(b.x, b.y + 0.5, b.z, b.radius * (0.2 + 0.45 * age), BLAST, fire, 0.5 * fire, 0.35);
        const core = Math.max(0, 1 - age * 2);
        ball(b.x, b.y + 0.8, b.z, b.radius * (0.12 + 0.2 * age), FLASH, core, 0.6 * core, 0.2);
        ball(
          b.x,
          b.y + 0.6 + age * 2,
          b.z,
          b.radius * (0.25 + 0.35 * age),
          SMOKE,
          0.4 * (1 - age),
          0.4 * (1 - age),
          0.3,
        );
      }
      for (const s of sparks) {
        if (s.life <= 0) continue;
        s.life -= seconds;
        // Clamped, so a long frame never swells a spark into a huge ball.
        const alpha = s.colour === IMPACT ? 0.6 : 0;
        ball(s.x, s.y, s.z, s.size * (1.4 - Math.max(0, s.life) * 4), s.colour, 0.8, alpha, 0.4);
      }
      for (const p of puffs) {
        if (p.life <= 0) continue;
        p.life -= seconds;
        const age = 1 - Math.max(0, p.life) / 0.5;
        const alpha = 0.5 * (1 - age);
        ball(p.x, p.y + age * 0.3, p.z, p.size * (0.5 + 1.1 * age), DUST, alpha, alpha, 0.45);
      }
      for (const m of muzzles) {
        if (m.life <= 0) continue;
        m.life -= seconds;
        if (!glow.room(FLAME_VERTICES)) continue;
        muzzleFlame(flameVertex, glow.triangle, m);
      }
      solid.end();
      glow.end();
    },
  };
}
