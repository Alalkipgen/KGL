/**
 * Wave Survival: the player's Weapons, throwables and gear, waves of Bots, loot and streak rewards,
 * stepped by the Sim Loop. Shots and sight go through WorldQuery, Bots patrol and hunt on the Road Graph,
 * the Squad fights beside the player, and everything lives in fixed pools.
 */
import { distanceToSegment, segmentsCross } from '../geo/segments';
import { HIT_TRUNK } from '../world/format';
import type { WorldData } from '../world/world-pack';
import type { WorldQuery } from '../world/world-query';
import { cameraSide, shoulderPoint } from './camera-rig';
import { createEvents, EVENT } from './events';
import { ACTION, type Intent } from './intent';
import { createNav } from './nav';
import {
  advanceJump,
  CROUCH_EYE,
  EYE_HEIGHT,
  JUMP,
  LEAN,
  MAX_PITCH,
  PRONE_EYE,
  type Actor,
  type Air,
} from './sim-loop';
import { createSquad, eyeOf, MAX_SQUAD, standing, type Mate, type OperatorId } from './squad';
import {
  AIRSTRIKE,
  ARMOR,
  BOT_KINDS,
  FIRE,
  FRAG,
  HEADSHOT,
  LEVELS,
  MEDKIT,
  RAID,
  SIGHTS,
  SMOKE,
  STREAK,
  THROW_SPEED,
  THROWS,
  WALL,
  WEAPON,
  WEAPONS,
  type Difficulty,
  type Level,
} from './weapons';

export const MAX_BOTS = 24;
/** The looks Bots come in, one character model each; they fight the same. */
export const BOT_VARIANTS = ['sac', 'pla', 'nscn'] as const;
export type BotVariant = (typeof BOT_VARIANTS)[number];
export const MAX_PROJECTILES = 24;
export const MAX_ZONES = 8;
export const MAX_WALLS = 3;
export const MAX_PICKUPS = 12;
export const BOT_RADIUS = 0.4;
export const BOT_HEIGHT = 1.85;
export const PLAYER_HEALTH = 100;
export { CROUCH_EYE, PRONE_EYE };
/**
 * The muzzle in third person: metres ahead of the head, to the camera's side and below the eye. A wall
 * in front of it takes the shot, even one the camera sees past.
 */
const MUZZLE = { ahead: 0.5, side: 0.25, below: 0.25 };
/**
 * Walls this near the muzzle take a bullet. Further off, the crosshair's line alone decides: there the
 * gun's line runs beside it, and a far corner would steal shots that look clear.
 */
const COVER = 5;
/** Metres a peeking head stays out of walls and trunks. */
const HEAD_GAP = 0.25;
/** Bots appear this far from the player, straight line. */
export const SPAWN_NEAR = 35;
export const SPAWN_FAR = 135;
/** Where the roads allow, no Bot appears this close to another. */
export const SPAWN_GAP = 20;
/** The share of spawns sent ahead of or beside the player; the rest go behind. */
const AHEAD_SHARE = 0.65;
/** A Bot this far off and out of view moves back into the player's surroundings. */
export const RECYCLE_AWAY = 165;
/** With this few Bots left in a wave they close in, and are moved back from `LAST_FEW_AWAY`. */
export const LAST_FEW = 3;
export const LAST_FEW_AWAY = 120;
/** Closing Bots walk towards the player until they are this near. */
const CLOSE_TO = 40;
/** How far Bots hear gunfire, and the louder rockets, mortar and blasts. */
export const HEARING = 70;
export const LOUD_HEARING = 100;
/** A Bot that sees the player or is hurt calls the Bots this close. */
export const CALL_RANGE = 30;
/** An alert Bot goes back to patrol after this long with the player out of sight and past `LOST_AWAY`. */
export const LOST_SECONDS = 12;
export const LOST_AWAY = 90;
/** A patrol walks at this share of a Bot's speed, and faster when closing in. */
const PATROL_PACE = 0.6;
const CLOSING_PACE = 0.8;
/** The chance a patrol stops at a junction, and the longest and shortest it stands there. */
const PAUSE_CHANCE = 0.35;
const PAUSE = { least: 0.8, most: 2.5 };
/** No Bot appears within this of a Neutral Site. */
export const NEUTRAL_GAP = 30;
const HEAD_FROM = 1.55;
const CHEST = 1.2;
const BREAK_SECONDS = 6;
const FIRST_BREAK = 3;
const SPAWN_EVERY = 0.7;
const SWITCH_SECONDS = 0.3;
/** Running with the Weapon holstered, the hands are free. */
export const HOLSTER_PACE = 1.15;
const BODY_SECONDS = 2;
const PICKUP_REACH = 1.3;
const PICKUP_SECONDS = 30;
/** A story's enemy not yet roused sees no further than this, and fights this far about its post. */
const SENTRY_SIGHT = 32;
const POST_ROOM = 2.5;

export interface Bot {
  x: number;
  z: number;
  yaw: number;
  /** Index into BOT_KINDS. */
  kind: number;
  variant: BotVariant;
  health: number;
  alive: boolean;
  /** Seconds since death while the body is still drawn, else −1. */
  dying: number;
  /** Road node it walks to, and the one it patrols from (−1 when unknown). */
  node: number;
  from: number;
  /** Patrolling the streets until it notices the player, then alert and hunting. */
  mode: 'patrol' | 'alert';
  /** Seconds an alert Bot has left before it gives up on a player far out of sight. */
  alertTimer: number;
  /** Seconds a patrol still stands at a junction. */
  pause: number;
  /** Where it was at the last progress check, and seconds since. */
  lastX: number;
  lastZ: number;
  since: number;
  /** Seconds it has had the player in sight. */
  seen: number;
  visible: boolean;
  look: number;
  cooldown: number;
  /** −1 or 1: the side it strafes to. */
  side: number;
  /** Metres walked, for the leg swing. */
  stride: number;
  /** Seconds left of its muzzle flash. */
  flash: number;
  /** Past the end of its road path, walking the last stretch straight to the player. */
  homing: boolean;
  /** The squadmate it fights, or −1 for the player. */
  prey: number;
  /** A story's enemy holding a post: it walks there by the points of `via`, `leg` of them done, and stays. */
  posted: boolean;
  holdX: number;
  holdZ: number;
  via: readonly Point[];
  leg: number;
}

export interface Point {
  x: number;
  z: number;
}

/** How a story stands, for the HUD, the minimap and the world to show. */
export interface MissionStatus {
  story: 'outpost' | 'rescue';
  /** The Outpost goes breach, hold, capture; the Rescue breach, unlock, escort. */
  phase: 'breach' | 'hold' | 'capture' | 'unlock' | 'escort';
  /** Where the objective is. */
  x: number;
  z: number;
  /**
   * How much of the flag is taken, or of the cell lock opened, 0 to 1; whether enemies in the ring stop it;
   * and whether the player stands in the ring, or by the cell door.
   */
  progress: number;
  contested: boolean;
  holding: boolean;
  seconds: number;
  /** DeDee as she is held in her cell, until the Rescue frees her. */
  captive?: Mate | null;
}

/** What a story may do to the battle it plays in. */
export interface Field {
  bots: readonly Bot[];
  /** Enemies in all and sent so far, and the medkits the player carries. */
  tally: { total: number; sent: number; medkits: number };
  alive(): number;
  /** Puts an enemy at (x, z) to hold `post`; false when there is no room for one. */
  enlist(x: number, z: number, kind: number, post: Point & { via: readonly Point[] }, yaw: number): boolean;
  /** Sends an enemy to hold `to`, by way of `via` when there is one. */
  redirect(bot: Bot, to: Point, via: Point | null): void;
  /** Whether a wall, fence or water lies between two points. */
  barred(x0: number, z0: number, x1: number, z1: number): boolean;
  /** Leaves a pickup that stays until taken. */
  supply(kind: PickupKind, x: number, z: number): void;
  /** Squadmates who bled out come back beside the player. */
  rejoin(player: Actor): void;
  /** The Squad as it stands. */
  squad: readonly Mate[];
  /** Brings `id` into the Squad at a spot of its own, with a way to walk and its own bleed-out. */
  join(id: OperatorId, player: Actor, own: { at: Point & { yaw: number }; way: readonly Point[]; bleed: number }): boolean;
  announce(objective: number): void;
  /** The story is won, or lost. */
  win(): void;
  lose(): void;
}

/** A story fought in place of the waves: its own numbers, its enemies and its way of winning. */
export interface Mission {
  level: Level;
  status: MissionStatus;
  /** Squadmates walk in the player's steps where a wall keeps them from the player. */
  trail?: boolean;
  begin(field: Field): void;
  /** `use` while the player holds the button with no squadmate in reach to revive. */
  step(field: Field, player: Actor, dt: number, use: boolean): void;
  /** A squadmate bled out. */
  bledOut?(field: Field, id: OperatorId): void;
}

export type ProjectileKind = 'frag' | 'molotov' | 'smoke' | 'rocket' | 'shell';

export interface Projectile {
  kind: ProjectileKind;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  /** Seconds it was launched with. */
  span: number;
  damage: number;
  blast: number;
  /** An enemy shell: it hurts the player in full and spares the Bots. */
  enemy: boolean;
}

export interface Zone {
  kind: 'fire' | 'smoke';
  active: boolean;
  x: number;
  z: number;
  radius: number;
  life: number;
  span: number;
}

export interface Wall {
  active: boolean;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  life: number;
  health: number;
}

export type PickupKind = 'health' | 'armor' | 'ammo';

export interface Pickup {
  kind: PickupKind;
  active: boolean;
  x: number;
  z: number;
  life: number;
}

export type CombatState = 'off' | 'fighting' | 'break' | 'over';

/** How much the view magnifies: the Scope on the Weapon, or its own aim, while aiming. */
export function magnification(state: { scoped: boolean; weapon: number; sight: readonly number[] }): number {
  if (!state.scoped) return 1;
  const sight = state.sight[state.weapon];
  return sight >= 0 ? SIGHTS[sight].zoom : WEAPONS[state.weapon].zoom;
}

/** A seeded generator (mulberry32), so a test can replay a fight. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which Bot kind the `index`th Bot of a wave is. */
export function botKind(wave: number, index: number): number {
  if (wave >= 4 && index % 6 === 5) return 3;
  if (wave >= 3 && index % 5 === 4) return 2;
  if (wave >= 2 && index % 4 === 3) return 1;
  return 0;
}

const pool = <T>(size: number, make: () => T): T[] => Array.from({ length: size }, make);

export function createCombat(
  world: Pick<WorldData, 'roads' | 'sites' | 'buildings'>,
  query: Pick<WorldQuery, 'moveCircle' | 'raycast' | 'isBlocked' | 'barred'>,
  random: () => number = seeded(Date.now()),
) {
  const { roads } = world;
  const nav = createNav(roads, query);
  const events = createEvents();

  // Road nodes a Bot may appear on: free, linked and away from every Neutral Site.
  const neutral = [...world.sites.filter((s) => s.neutral), ...world.buildings.filter((b) => b.neutral)];
  const allowed = new Uint8Array(nav.nodes);
  for (let i = 0; i < nav.nodes; i++) {
    const [x, z] = [roads.x[i], roads.z[i]];
    if (!nav.linked(i) || query.isBlocked(x, z, 0.6)) continue;
    allowed[i] = neutral.some((n) => Math.hypot(n.x - x, n.z - z) < NEUTRAL_GAP) ? 0 : 1;
  }

  // prettier-ignore
  const bots = pool<Bot>(MAX_BOTS, () => ({
    x: 0, z: 0, yaw: 0, kind: 0, variant: 'sac', health: 0, alive: false, dying: -1, node: 0, from: -1, mode: 'patrol',
    alertTimer: 0, pause: 0, lastX: 0, lastZ: 0, since: 0, seen: 0, visible: false, look: 0, cooldown: 0,
    side: 1, stride: 0, flash: 0, homing: false, prey: -1, posted: false, holdX: 0, holdZ: 0, via: [], leg: 0,
  }));
  // prettier-ignore
  const projectiles = pool<Projectile>(MAX_PROJECTILES, () => ({
    kind: 'frag', active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, span: 0, damage: 0, blast: 0,
    enemy: false,
  }));
  // prettier-ignore
  const zones = pool<Zone>(MAX_ZONES, () => ({ kind: 'fire', active: false, x: 0, z: 0, radius: 0, life: 0, span: 0 }));
  // prettier-ignore
  const walls = pool<Wall>(MAX_WALLS, () => ({ active: false, ax: 0, az: 0, bx: 0, bz: 0, life: 0, health: 0 }));
  const pickups = pool<Pickup>(MAX_PICKUPS, () => ({
    kind: 'health',
    active: false,
    x: 0,
    z: 0,
    life: 0,
  }));

  const state = {
    status: 'off' as CombatState,
    /** A story ended in victory; the status is then 'over' too. */
    won: false,
    difficulty: 'normal' as Difficulty,
    wave: 0,
    score: 0,
    kills: 0,
    /** Bots the Squad has killed, and squadmates the player has revived. */
    squadKills: 0,
    revives: 0,
    /** The DOWN squadmate within reach to revive, or −1. */
    revivable: -1,
    health: PLAYER_HEALTH,
    armor: 0,
    weapon: WEAPON.m4 as number,
    previous: WEAPON.pistol as number,
    ammo: WEAPONS.map((w) => w.magazine),
    reserve: WEAPONS.map((w) => w.reserve),
    /** Frag, Molotov and smoke left, and which one the throw button throws. */
    throws: THROWS.map((t) => t.carried as number),
    throwKind: 0,
    medkits: MEDKIT.carried,
    walls: WALL.carried,
    /** Seconds of reload or healing left, 0 when ready. */
    reloading: 0,
    healing: 0,
    scoped: false,
    /** The Weapon is stowed and the hands are empty. */
    holstered: false,
    /** The Scope on each Weapon, kept from fight to fight. */
    sight: WEAPONS.map((w) => w.sight),
    crouched: false,
    prone: false,
    /** Peeking: −1 to the left, 1 to the right, 0 upright. */
    lean: 0 as -1 | 0 | 1,
    /** Kills without dying, UAV seconds left and airstrikes ready. */
    streak: 0,
    uav: 0,
    strikes: 0,
    /** Bots of this wave: in all, and already sent in. */
    total: 0,
    sent: 0,
    /** Seconds until the next wave. */
    pause: 0,
    /** Where the mortar would land, while it is in hand. */
    mortar: { x: 0, z: 0 },
    /** Where the enemy airstrike is aimed, and the seconds of warning left: 0 when none is coming. */
    raid: { x: 0, z: 0, warning: 0 },
    /** A Bot is under the crosshair. */
    onTarget: false,
    /** In third person, a wall in front of the gun would take the shot short of the crosshair. */
    blocked: false,
    /** The camera is behind the player, as the Camera Rig decided last frame. */
    third: false,
    autoFire: false,
    /** Shots bend onto a Bot near the crosshair. */
    aimAssist: true,
  };
  let level: Level = LEVELS.normal;
  let mission: Mission | null = null;
  let cooldown = 0;
  let throwing = 0;
  let spawnIn = 0;
  let retarget = 0;
  let calm = 0;
  let burn = 0;
  /** The fight's time, and when the next enemy shot of a story's volley may go. */
  let clock = 0;
  let volley = 0;
  let raidIn = 0;
  let moving = false;
  let sprinting = false;
  /** The way the player walks, or faces when standing: most Bots appear that way. */
  const heading = { x: 0, z: -1 };
  const stood = { x: 0, z: 0 };
  /** So few Bots are left in the wave that they come to the player. */
  let closing = false;
  /** The jump under way. */
  const air: Air = { rise: 0, climb: 0 };
  const queued = { fire: false, actions: 0, weapon: -1, sight: -1 };
  /** The aim direction of the step, and the hit of the last trace. */
  const aim = { x: 0, y: 0, z: 0 };
  const shot = { bot: -1, distance: 0, head: false };
  /** Third person: the shoulder point, the muzzle, the point under the crosshair and the gun's turn. */
  const anchor = { x: 0, y: 0, z: 0 };
  const muzzle = { x: 0, y: 0, z: 0, buried: false };
  const point = { x: 0, y: 0, z: 0 };
  const turn = { yaw: 0, pitch: 0 };

  /** Scoping looks through the eyes, whatever the camera did last frame. */
  const behind = () => state.third && !state.scoped;

  const squad = createSquad({
    query,
    nav,
    roads,
    random,
    events,
    bots,
    walls,
    tally: state,
    screened,
    inSight,
    hit: (bot, damage, head) => hurtBot(bot, damage, head, false, true),
    heard: (x, z) => noise(x, z, HEARING),
  });

  const botsLeft = () => {
    let left = state.total - state.sent;
    for (let i = 0; i < MAX_BOTS; i++) if (bots[i].alive) left++;
    return left;
  };

  function direction(yaw: number, pitch: number) {
    const flat = Math.cos(pitch);
    aim.x = -Math.sin(yaw) * flat;
    aim.y = Math.sin(pitch);
    aim.z = -Math.cos(yaw) * flat;
  }

  /** Smoke or a shield wall between two points at eye height. */
  function screened(ax: number, az: number, bx: number, bz: number): boolean {
    for (let i = 0; i < MAX_ZONES; i++) {
      const zone = zones[i];
      if (
        zone.active &&
        zone.kind === 'smoke' &&
        distanceToSegment(zone.x, zone.z, ax, az, bx, bz) < zone.radius * 0.85
      ) {
        return true;
      }
    }
    for (let i = 0; i < MAX_WALLS; i++) {
      const w = walls[i];
      if (w.active && segmentsCross(ax, az, bx, bz, w.ax, w.az, w.bx, w.bz)) return true;
    }
    return false;
  }

  /** Where the head is: beside the body while peeking. The returned object is reused. */
  const head = { x: 0, z: 0 };
  function headOf(player: Actor) {
    head.x = player.x + Math.cos(player.yaw) * player.lean;
    head.z = player.z - Math.sin(player.yaw) * player.lean;
    return head;
  }

  /** Distance along the aim ray to the first wall, shield or the ground, at most `range`. */
  function solid(ox: number, oy: number, oz: number, range: number): number {
    const wall = query.raycast(ox, oy, oz, aim.x, aim.y, aim.z, range);
    let limit = wall ? wall.distance : range;
    if (aim.y < -1e-6) limit = Math.min(limit, -oy / aim.y);
    for (let i = 0; i < MAX_WALLS; i++) {
      const w = walls[i];
      if (!w.active) continue;
      const ex = w.bx - w.ax;
      const ez = w.bz - w.az;
      const denom = aim.x * ez - aim.z * ex;
      if (Math.abs(denom) < 1e-9) continue;
      const t = ((w.ax - ox) * ez - (w.az - oz) * ex) / denom;
      const s = ((w.ax - ox) * aim.z - (w.az - oz) * aim.x) / denom;
      if (t >= 0 && t < limit && s >= 0 && s <= 1 && oy + aim.y * t < WALL.height) limit = t;
    }
    return limit;
  }

  /** Distance along the aim ray to the Bot's body, or Infinity. */
  function meets(bot: Bot, ox: number, oy: number, oz: number): number {
    const fx = ox - bot.x;
    const fz = oz - bot.z;
    const radius = BOT_RADIUS + (bot.kind === 2 ? 0.15 : 0.05);
    const a = aim.x * aim.x + aim.z * aim.z;
    const b = 2 * (fx * aim.x + fz * aim.z);
    const c = fx * fx + fz * fz - radius * radius;
    const root = b * b - 4 * a * c;
    if (root < 0 || a < 1e-9) return Infinity;
    const near = (-b - Math.sqrt(root)) / (2 * a);
    const t = near >= 0 ? near : (-b + Math.sqrt(root)) / (2 * a);
    if (t < 0) return Infinity;
    const y = oy + aim.y * t;
    return y >= 0 && y <= BOT_HEIGHT ? t : Infinity;
  }

  /** Fills `shot` with the first Bot the aim ray meets before anything solid. */
  function trace(ox: number, oy: number, oz: number, range: number) {
    shot.bot = -1;
    shot.distance = solid(ox, oy, oz, range);
    shot.head = false;
    for (let i = 0; i < MAX_BOTS; i++) {
      if (!bots[i].alive) continue;
      const t = meets(bots[i], ox, oy, oz);
      if (t >= shot.distance) continue;
      shot.bot = i;
      shot.distance = t;
      shot.head = oy + aim.y * t >= HEAD_FROM;
    }
  }

  function anchorOf(player: Actor) {
    const { x, z } = headOf(player);
    return shoulderPoint(query, x, player.eye, z, player.yaw, player.lean, anchor);
  }

  /** Where the muzzle is; `buried` when a wall or shield between it and the head holds it back. */
  function muzzleOf(player: Actor) {
    const { x, z } = headOf(player);
    const y = player.eye - MUZZLE.below;
    const side = cameraSide(player.lean) * MUZZLE.side;
    const dx = -Math.sin(player.yaw) * MUZZLE.ahead + Math.cos(player.yaw) * side;
    const dz = -Math.cos(player.yaw) * MUZZLE.ahead - Math.sin(player.yaw) * side;
    const reach = Math.hypot(dx, dz);
    aim.x = dx / reach;
    aim.y = 0;
    aim.z = dz / reach;
    const clear = solid(x, y, z, reach);
    muzzle.buried = clear < reach;
    const d = muzzle.buried ? Math.max(0, clear - 0.05) : reach;
    muzzle.x = x + aim.x * d;
    muzzle.y = y;
    muzzle.z = z + aim.z * d;
    return muzzle;
  }

  /** Puts `point` on what the crosshair shows in third person and returns the Bot there, or −1. */
  function crosshair(player: Actor, range: number): number {
    const from = anchorOf(player);
    direction(player.yaw, player.pitch);
    trace(from.x, from.y, from.z, range);
    point.x = from.x + aim.x * shot.distance;
    point.y = from.y + aim.y * shot.distance;
    point.z = from.z + aim.z * shot.distance;
    return shot.bot;
  }

  /** Turns the gun from the muzzle onto `point`, or straight ahead when that is beside the barrel. */
  function turnToPoint(player: Actor) {
    const dx = point.x - muzzle.x;
    const dz = point.z - muzzle.z;
    const ahead = -dx * Math.sin(player.yaw) - dz * Math.cos(player.yaw);
    turn.yaw = ahead < 0.3 ? player.yaw : Math.atan2(-dx, -dz);
    turn.pitch = ahead < 0.3 ? player.pitch : Math.atan2(point.y - muzzle.y, Math.hypot(dx, dz));
  }

  /**
   * Metres from the muzzle towards (x, y, z) where a wall or shield within `within` takes the shot, or
   * −1 when the way is clear. A muzzle held back by a wall is stopped at once.
   */
  function stoppedAt(x: number, y: number, z: number, within: number): number {
    if (muzzle.buried) return 0;
    const dx = x - muzzle.x;
    const dy = y - muzzle.y;
    const dz = z - muzzle.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-3) return -1;
    aim.x = dx / length;
    aim.y = dy / length;
    aim.z = dz / length;
    const reach = Math.min(length, within);
    const clear = solid(muzzle.x, muzzle.y, muzzle.z, reach);
    return clear < reach - 0.1 ? clear : -1;
  }

  /** Whether nothing solid lies between (x, y, z) and the Bot's chest. */
  const sees = (x: number, y: number, z: number, bot: Bot) =>
    !query.raycast(x, y, z, bot.x - x, CHEST - y, bot.z - z, Math.hypot(bot.x - x, CHEST - y, bot.z - z));

  /** Whether `bot` is in clear sight of (x, y, z): no building or trunk, smoke or Shield Wall between. */
  const clearly = (x: number, y: number, z: number, bot: Bot) => sees(x, y, z, bot) && !screened(x, z, bot.x, bot.z);

  /**
   * The visible Bot nearest the crosshair inside `cone`, or −1. In third person the camera must see it
   * and the gun must have a way past nearby cover.
   */
  function assisted(player: Actor, range: number, cone: number, third = false): number {
    let best = -1;
    let bestOff = Infinity;
    if (third && muzzleOf(player).buried) return best;
    const from = third ? anchorOf(player) : headOf(player);
    const eye = third ? anchor.y : player.eye;
    const { x, z } = from;
    for (let i = 0; i < MAX_BOTS; i++) {
      const bot = bots[i];
      if (!bot.alive) continue;
      const dx = bot.x - x;
      const dz = bot.z - z;
      const flat = Math.hypot(dx, dz);
      if (flat > range || flat < 0.3) continue;
      const wide = Math.atan2(-dx, -dz) - player.yaw;
      const off = Math.abs(Math.atan2(Math.sin(wide), Math.cos(wide)));
      const height = eye + Math.tan(player.pitch) * flat;
      // Up and down, the whole body counts.
      const tall =
        height < 0.2 ? Math.atan2(0.2 - height, flat) : height > 1.9 ? Math.atan2(height - 1.9, flat) : 0;
      const miss = Math.hypot(Math.max(0, off - Math.atan2(BOT_RADIUS, flat)), tall);
      if (miss > cone || off >= bestOff) continue;
      if (!sees(x, eye, z, bot) || (third && stoppedAt(bot.x, CHEST, bot.z, COVER) >= 0)) continue;
      if (screened(x, z, bot.x, bot.z)) continue;
      best = i;
      bestOff = off;
    }
    return best;
  }

  function drop(x: number, z: number) {
    // Scaled so a story's chance of a drop keeps the same mix of pickups.
    const roll = random() * (0.45 / (level.drops ?? 0.45));
    if (roll > 0.45) return;
    const p = pickups.find((k) => !k.active);
    if (!p) return;
    p.kind = roll < 0.18 ? 'health' : roll < 0.3 ? 'armor' : 'ammo';
    p.active = true;
    p.x = x;
    p.z = z;
    p.life = PICKUP_SECONDS;
  }

  /** The Bot now knows of the player. With `call` it also alerts the Bots close by. */
  function alert(bot: Bot, call = false) {
    bot.alertTimer = LOST_SECONDS;
    if (bot.mode === 'patrol') {
      bot.mode = 'alert';
      bot.pause = 0;
      // Part way along a street, it turns round when the player is back that way.
      if (bot.from >= 0 && nav.distance[bot.from] < nav.distance[bot.node]) bot.node = bot.from;
    }
    if (!call) return;
    for (let i = 0; i < MAX_BOTS; i++) {
      const other = bots[i];
      if (other !== bot && other.alive && Math.hypot(other.x - bot.x, other.z - bot.z) <= CALL_RANGE)
        alert(other);
    }
  }

  /** Alerts every Bot that hears a shot or a blast at (x, z). */
  function noise(x: number, z: number, range: number) {
    for (let i = 0; i < MAX_BOTS; i++) {
      const bot = bots[i];
      if (bot.alive && Math.hypot(bot.x - x, bot.z - z) <= range) alert(bot);
    }
  }

  /** `ally`: a squadmate's bullet, which earns the player no hit mark, score or streak. */
  function hurtBot(bot: Bot, damage: number, head: boolean, quiet = false, ally = false) {
    if (!bot.alive) return;
    alert(bot, true);
    bot.health -= damage;
    bot.seen = Math.max(bot.seen, level.reaction * 0.5);
    if (!quiet && !ally) events.add(head ? EVENT.headshot : EVENT.hit, damage, bot.x, head ? 1.7 : CHEST, bot.z);
    if (bot.health > 0) return;
    bot.alive = false;
    bot.dying = 0;
    if (ally) state.squadKills++;
    else {
      state.kills++;
      state.score += (head ? 150 : 100) + bot.kind * 50;
    }
    events.add(EVENT.kill, ally ? 2 : head ? 1 : 0, bot.x, CHEST, bot.z);
    drop(bot.x, bot.z);
    if (ally) return;
    state.streak++;
    if (state.streak % STREAK.strike === 0) {
      state.strikes++;
      events.add(EVENT.strikeReady, state.streak);
    } else if (state.streak % STREAK.uav === 0) {
      state.uav = STREAK.uavSeconds;
      events.add(EVENT.uav, state.streak);
    }
  }

  function hurtPlayer(amount: number, fromX: number, fromZ: number) {
    if (state.status !== 'fighting' && state.status !== 'break') return;
    const soaked = Math.min(state.armor, amount * ARMOR.share);
    state.armor -= soaked;
    state.health = Math.max(0, state.health - (amount - soaked));
    calm = 0;
    events.add(EVENT.hurt, amount, fromX, 0, fromZ);
    if (state.health > 0) return;
    state.status = 'over';
    state.scoped = false;
    events.add(EVENT.over, state.wave);
  }

  function hurtWall(w: Wall, damage: number) {
    w.health -= damage;
    if (w.health <= 0) w.active = false;
  }

  function explode(
    player: Actor,
    x: number,
    y: number,
    z: number,
    damage: number,
    blast: number,
    enemy = false,
  ) {
    events.add(EVENT.explosion, blast, x, y, z);
    if (!enemy) noise(x, z, LOUD_HEARING);
    const from = Math.max(0.5, y);
    const reaches = (tx: number, tz: number, flat: number) =>
      flat < 0.3 || !query.raycast(x, from, z, tx - x, CHEST - from, tz - z, Math.hypot(flat, CHEST - from));
    for (let i = 0; i < MAX_BOTS && !enemy; i++) {
      const bot = bots[i];
      if (!bot.alive) continue;
      const flat = Math.hypot(bot.x - x, bot.z - z);
      if (flat < blast && reaches(bot.x, bot.z, flat))
        hurtBot(bot, damage * (1 - (0.6 * flat) / blast), false);
    }
    for (let i = 0; i < MAX_WALLS; i++) {
      const w = walls[i];
      if (w.active && distanceToSegment(x, z, w.ax, w.az, w.bx, w.bz) < blast * 0.6) hurtWall(w, damage * 2);
    }
    // Enemy shells hurt the Squad too; the player's own blasts never do.
    for (let i = 0; enemy && i < MAX_SQUAD; i++) {
      const mate = squad.mates[i];
      if (!standing(mate)) continue;
      const flat = Math.hypot(mate.x - x, mate.z - z);
      if (flat < blast && reaches(mate.x, mate.z, flat)) squad.damage(i, damage * 0.5 * (1 - (0.6 * flat) / blast));
    }
    const own = Math.hypot(player.x - x, player.z - z);
    // Smoke and shields do not stop shells from above; walls of buildings still do.
    if (own < blast && (enemy || !screened(x, z, player.x, player.z)) && reaches(player.x, player.z, own)) {
      hurtPlayer(damage * (enemy ? 1 - (0.6 * own) / blast : 0.25 * (1 - own / blast)), x, z);
    }
  }

  function settle(kind: Zone['kind'], x: number, z: number, radius: number, seconds: number) {
    const zone = zones.find((c) => !c.active) ?? zones[0];
    zone.kind = kind;
    zone.active = true;
    zone.x = x;
    zone.z = z;
    zone.radius = radius;
    zone.life = zone.span = seconds;
    events.add(kind === 'fire' ? EVENT.burn : EVENT.smoke, radius, x, 0.2, z);
  }

  function launch(
    kind: ProjectileKind,
    x: number,
    y: number,
    z: number,
    life: number,
  ): Projectile | undefined {
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const p = projectiles[i];
      if (p.active) continue;
      p.kind = kind;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = p.vy = p.vz = 0;
      p.life = p.span = life;
      p.damage = p.blast = 0;
      p.enemy = false;
      return p;
    }
  }

  function reload() {
    const i = state.weapon;
    const weapon = WEAPONS[i];
    if (
      weapon.kind === 'melee' ||
      state.reloading ||
      state.ammo[i] >= weapon.magazine ||
      state.reserve[i] <= 0
    )
      return;
    state.reloading = weapon.reload;
    state.scoped = false;
    events.add(EVENT.reload, i);
  }

  /** Stows or draws the Weapon, which takes as long as a switch; a stowed one stops aiming and reloading. */
  function holster(stow: boolean) {
    if (state.holstered === stow) return;
    state.holstered = stow;
    cooldown = Math.max(cooldown, SWITCH_SECONDS);
    if (!stow) return;
    state.scoped = false;
    state.reloading = 0;
  }

  function select(i: number) {
    if (i === state.weapon || i < 0 || i >= WEAPONS.length) return;
    state.previous = state.weapon;
    state.weapon = i;
    state.reloading = 0;
    state.scoped = false;
    cooldown = SWITCH_SECONDS;
  }

  /** Puts the mortar's landing spot along the heading: further the higher the aim. */
  function sight(player: Actor) {
    const far = Math.max(15, Math.min(WEAPONS[WEAPON.mortar].range, 60 + player.pitch * 260));
    state.mortar.x = Math.max(-995, Math.min(995, player.x - Math.sin(player.yaw) * far));
    state.mortar.z = Math.max(-995, Math.min(995, player.z - Math.cos(player.yaw) * far));
  }

  function swing(player: Actor) {
    const weapon = WEAPONS[WEAPON.knife];
    const bot = assisted(player, weapon.range, 0.7);
    cooldown = weapon.interval;
    events.add(EVENT.swing, 0, player.x, 1.3, player.z);
    if (bot >= 0) hurtBot(bots[bot], weapon.damage, false);
  }

  function fire(player: Actor, target: number) {
    const i = state.weapon;
    const weapon = WEAPONS[i];
    if (weapon.kind === 'melee') return swing(player);
    if (state.ammo[i] <= 0) {
      if (state.reserve[i] > 0) return reload();
      events.add(EVENT.empty, i);
      cooldown = 0.4;
      return;
    }
    state.ammo[i]--;
    cooldown = weapon.interval;
    noise(player.x, player.z, weapon.kind === 'bullet' ? HEARING : LOUD_HEARING);
    const third = behind() && weapon.kind !== 'mortar';
    let { x: ox, z: oz } = headOf(player);
    let oy = player.eye;
    let yaw = player.yaw;
    let pitch = player.pitch;
    // Where the crosshair's line starts: the eye, or the shoulder point in third person.
    let sx = ox;
    let sy = oy;
    let sz = oz;
    if (third) {
      crosshair(player, weapon.range);
      ({ x: sx, y: sy, z: sz } = anchor);
      muzzleOf(player);
      ({ x: ox, y: oy, z: oz } = muzzle);
    }
    direction(yaw, pitch);
    if (weapon.kind === 'mortar') {
      sight(player);
      const shell = launch('shell', ox, 2, oz, 2.2);
      if (shell) {
        // Aimed at the landing spot; the drawing lofts it on the way.
        shell.vx = (state.mortar.x - ox) / 2.2;
        shell.vz = (state.mortar.z - oz) / 2.2;
        shell.damage = weapon.damage;
        shell.blast = weapon.blast;
      }
      events.add(EVENT.shot, i, ox, 1.4, oz);
    } else if (weapon.kind === 'rocket') {
      // A rocket flies for real, from the muzzle at the crosshair's point.
      if (third) {
        turnToPoint(player);
        direction(turn.yaw, turn.pitch);
      }
      // It starts at the muzzle, or a metre ahead of the eyes, but never past a wall: there it bursts.
      const low = third ? oy : oy - 0.15;
      const clear = third ? 0 : solid(ox, low, oz, 1);
      const wall = third ? muzzle.buried : clear < 1;
      const d = third ? 0 : wall ? Math.max(0, clear - 0.05) : 1;
      const rocket = launch('rocket', ox + aim.x * d, low + aim.y * d, oz + aim.z * d, wall ? 0 : 3.5);
      if (rocket) {
        rocket.vx = aim.x * 60;
        rocket.vy = aim.y * 60;
        rocket.vz = aim.z * 60;
        rocket.damage = weapon.damage;
        rocket.blast = weapon.blast;
      }
      events.add(EVENT.shot, i, ox, 1.6, oz);
    } else {
      if (target >= 0) {
        // Bend onto the assisted Bot, keeping the height aimed at.
        const bot = bots[target];
        const dx = bot.x - sx;
        const dz = bot.z - sz;
        const flat = Math.hypot(dx, dz);
        const height = Math.max(0.8, Math.min(1.7, sy + Math.tan(player.pitch) * flat));
        yaw = Math.atan2(-dx, -dz);
        pitch = Math.atan2(height - sy, flat);
      }
      const still = state.prone ? 0.45 : state.crouched ? 0.65 : 1;
      const stance = (moving ? 1.6 : 1) * (air.rise ? 2 : still);
      // Aiming steadies every gun, and a bolt-action completely.
      const scope = !state.scoped ? 1 : weapon.bolt ? 0 : 0.45;
      const spread = weapon.spread * stance * scope;
      let tx = 0;
      let ty = 0;
      let tz = 0;
      // Tracers leave from the muzzle; in first person the drawing puts it below the eye.
      const from = third ? oy : oy - 0.25;
      for (let pellet = 0; pellet < weapon.pellets; pellet++) {
        direction(yaw + (random() - 0.5) * 2 * spread, pitch + (random() - 0.5) * 2 * spread);
        trace(sx, sy, sz, weapon.range);
        const d = shot.distance;
        tx = sx + aim.x * d;
        ty = sy + aim.y * d;
        tz = sz + aim.z * d;
        // Cover in front of the gun takes the bullet, wherever the camera sees.
        const stop = third ? stoppedAt(tx, ty, tz, COVER) : -1;
        if (stop >= 0) {
          tx = ox + (muzzle.buried ? 0 : aim.x * stop);
          ty = oy + (muzzle.buried ? 0 : aim.y * stop);
          tz = oz + (muzzle.buried ? 0 : aim.z * stop);
          shot.bot = -1;
        }
        events.add(EVENT.shot, i, ox, from, oz, tx, ty, tz);
        if (shot.bot >= 0)
          hurtBot(bots[shot.bot], weapon.damage * (shot.head ? HEADSHOT : 1), shot.head, pellet > 2);
      }
    }
    const kick = state.prone ? 0.45 : state.crouched ? 0.6 : 1;
    player.pitch = Math.min(MAX_PITCH, player.pitch + weapon.recoil * kick);
    if (!state.ammo[i] && state.reserve[i] > 0) reload();
  }

  function throwOne(player: Actor) {
    const kind = state.throwKind;
    if (state.throws[kind] <= 0 || throwing > 0) return;
    direction(player.yaw, player.pitch);
    const name = THROWS[kind].name.toLowerCase() as ProjectileKind;
    const { x, z } = headOf(player);
    const thrown = launch(name, x, player.eye - 0.2, z, THROWS[kind].fuse);
    if (!thrown) return;
    state.throws[kind]--;
    throwing = 0.8;
    thrown.vx = aim.x * THROW_SPEED;
    thrown.vy = aim.y * THROW_SPEED + 3.5;
    thrown.vz = aim.z * THROW_SPEED;
    thrown.damage = FRAG.damage;
    thrown.blast = FRAG.blast;
    events.add(EVENT.throw, kind, player.x, 1.5, player.z);
  }

  function raise(player: Actor) {
    if (state.walls <= 0) return;
    const x = player.x - Math.sin(player.yaw) * WALL.ahead;
    const z = player.z - Math.cos(player.yaw) * WALL.ahead;
    if (query.isBlocked(x, z, 0.1)) return;
    const w = walls.find((c) => !c.active) ?? walls[0];
    const sx = (Math.cos(player.yaw) * WALL.width) / 2;
    const sz = (-Math.sin(player.yaw) * WALL.width) / 2;
    w.active = true;
    w.ax = x - sx;
    w.az = z - sz;
    w.bx = x + sx;
    w.bz = z + sz;
    w.life = WALL.seconds;
    w.health = WALL.health;
    state.walls--;
    events.add(EVENT.wall, 0, x, 0, z);
  }

  /** Calls shells down on the spot under the crosshair. */
  function strike(player: Actor) {
    if (state.strikes <= 0) return;
    const from = behind() ? anchorOf(player) : headOf(player);
    const up = behind() ? anchor.y : player.eye;
    direction(player.yaw, Math.min(player.pitch, -0.02));
    const d = Math.max(12, solid(from.x, up, from.z, 90));
    const x = from.x + aim.x * d;
    const z = from.z + aim.z * d;
    state.strikes--;
    for (let k = 0; k < AIRSTRIKE.shells; k++) {
      const shell = launch(
        'shell',
        x + (random() - 0.5) * AIRSTRIKE.scatter,
        2,
        z + (random() - 0.5) * AIRSTRIKE.scatter,
        1.2 + k * 0.22,
      );
      if (!shell) break;
      shell.damage = AIRSTRIKE.damage;
      shell.blast = AIRSTRIKE.blast;
    }
  }

  function gear(player: Actor, fire: boolean, dt: number) {
    const actions = queued.actions;
    if (actions & ACTION.holster) holster(!state.holstered);
    // Choosing a Weapon, or using the one stowed, draws it first.
    const used = fire || actions & (ACTION.swap | ACTION.scope | ACTION.reload | ACTION.throw);
    if (used || queued.weapon >= 0) holster(false);
    if (actions & ACTION.swap) select(state.previous);
    if (queued.weapon >= 0) select(queued.weapon);
    if (actions & ACTION.reload) reload();
    if (actions & ACTION.nextThrow) state.throwKind = (state.throwKind + 1) % THROWS.length;
    if (actions & ACTION.throw) throwOne(player);
    const held = WEAPONS[state.weapon];
    if (actions & ACTION.scope && !state.reloading && (held.mount >= 0 || held.zoom > 1))
      state.scoped = !state.scoped;
    if (held.mount >= 0) {
      if (actions & ACTION.sight)
        state.sight[state.weapon] = (state.sight[state.weapon] + 1) % (held.mount + 1);
      if (queued.sight >= 0 && queued.sight <= held.mount) state.sight[state.weapon] = queued.sight;
    }
    stance(actions);
    if (actions & ACTION.medkit && state.medkits > 0 && !state.healing && state.health < PLAYER_HEALTH) {
      state.medkits--;
      state.healing = MEDKIT.seconds;
      events.add(EVENT.heal);
    }
    if (actions & ACTION.wall) raise(player);
    if (actions & ACTION.strike) strike(player);
    if (state.healing) {
      state.healing = Math.max(0, state.healing - dt);
      if (!state.healing) state.health = Math.min(PLAYER_HEALTH, state.health + MEDKIT.heal);
    }
    player.pace = state.prone ? 0.25 : state.crouched || state.healing ? 0.55 : state.scoped ? 0.65 : 1;
    if (state.holstered && !state.crouched && !state.prone && !state.healing) player.pace *= HOLSTER_PACE;
    const eye = state.prone ? PRONE_EYE : state.crouched ? CROUCH_EYE : EYE_HEIGHT;
    // The jump rides on top of the smoothed eye height.
    const ground = player.eye - air.rise;
    advanceJump(air, dt);
    player.eye = ground + (eye - ground) * Math.min(1, dt * 12) + air.rise;
    peek(player, dt);
  }

  /** Crouch, lie down, jump or peek. A jump while low only stands up, as in phone shooters. */
  function stance(actions: number) {
    if (actions & ACTION.crouch) {
      state.crouched = !state.crouched;
      state.prone = false;
    }
    if (actions & ACTION.prone && !air.rise) {
      state.prone = !state.prone;
      state.crouched = false;
    }
    if (actions & ACTION.jump) {
      if (state.crouched || state.prone) state.crouched = state.prone = false;
      else if (!air.rise && !air.climb) air.climb = JUMP.speed;
    }
    if (actions & ACTION.peekLeft) state.lean = state.lean < 0 ? 0 : -1;
    if (actions & ACTION.peekRight) state.lean = state.lean > 0 ? 0 : 1;
    // Nobody peeks lying down, in the air or at a run.
    if (state.prone || air.climb || air.rise || sprinting) state.lean = 0;
  }

  /** Moves the head out to the side chosen, stopping short of walls and trunks. */
  function peek(player: Actor, dt: number) {
    const to = state.lean * LEAN;
    player.lean += (to - player.lean) * Math.min(1, dt * 10);
    if (Math.abs(player.lean - to) < 0.005) player.lean = to;
    if (!player.lean) return;
    const side = Math.sign(player.lean);
    const [dx, dz] = [Math.cos(player.yaw) * side, -Math.sin(player.yaw) * side];
    const wall = query.raycast(player.x, player.eye, player.z, dx, 0, dz, LEAN + HEAD_GAP);
    if (wall) player.lean = side * Math.min(Math.abs(player.lean), Math.max(0, wall.distance - HEAD_GAP));
  }

  function weapons(player: Actor, intent: Intent, dt: number) {
    cooldown = Math.max(0, cooldown - dt);
    throwing = Math.max(0, throwing - dt);
    gear(player, intent.fire || queued.fire, dt);
    if (state.reloading) {
      state.reloading = Math.max(0, state.reloading - dt);
      if (!state.reloading) {
        const i = state.weapon;
        const loaded = Math.min(WEAPONS[i].magazine - state.ammo[i], state.reserve[i]);
        state.ammo[i] += loaded;
        state.reserve[i] -= loaded;
      }
    }
    const weapon = WEAPONS[state.weapon];
    let target = -1;
    state.onTarget = state.blocked = false;
    const third = behind();
    if (state.holstered) return consume();
    if (third && (weapon.kind === 'bullet' || weapon.kind === 'rocket')) {
      const seen = crosshair(player, weapon.range);
      muzzleOf(player);
      const within = weapon.kind === 'rocket' ? weapon.range : COVER;
      state.blocked = stoppedAt(point.x, point.y, point.z, within) >= 0;
      state.onTarget = weapon.kind === 'bullet' && seen >= 0 && !state.blocked;
    }
    if (weapon.kind === 'bullet') {
      if (state.aimAssist) target = assisted(player, weapon.range, level.assist, third);
      if (target >= 0) {
        state.onTarget = true;
        state.blocked = false;
      } else if (!third) {
        direction(player.yaw, player.pitch);
        const { x, z } = headOf(player);
        trace(x, player.eye, z, weapon.range);
        state.onTarget = shot.bot >= 0;
      }
    } else if (weapon.kind === 'melee') {
      if (state.aimAssist) state.onTarget = assisted(player, weapon.range, 0.5) >= 0;
      else {
        // Without Aim Assist only a Bot straight ahead counts, with no snapping onto one beside it.
        direction(player.yaw, player.pitch);
        const { x, z } = headOf(player);
        trace(x, player.eye, z, weapon.range);
        state.onTarget = shot.bot >= 0;
      }
    } else if (weapon.kind === 'mortar') {
      sight(player);
    }
    // Without Aim Assist the crosshair reports a Bot only for Auto Fire, which shoots exactly along it.
    if (!state.aimAssist && !state.autoFire) state.onTarget = false;
    const auto = state.autoFire && state.onTarget && (!weapon.bolt || state.scoped);
    // Holding REVIVE keeps the hands on the wound, and holding OPEN CELL on the lock.
    const busy = intent.revive && (state.revivable >= 0 || !!(mission?.status.captive && mission.status.holding));
    if ((intent.fire || queued.fire || auto) && !busy && !cooldown && !state.reloading && !state.healing)
      fire(player, target);
    consume();
  }

  /** The one-off commands of this step are done. */
  function consume() {
    queued.fire = false;
    queued.actions = 0;
    queued.weapon = queued.sight = -1;
  }

  /** Whether (x, z) keeps the Spawn gap from every living Bot but `except`. */
  function apart(x: number, z: number, except: Bot | null) {
    for (let i = 0; i < MAX_BOTS; i++) {
      const bot = bots[i];
      if (bot !== except && bot.alive && Math.hypot(bot.x - x, bot.z - z) < SPAWN_GAP) return false;
    }
    return true;
  }

  /**
   * A reachable node on the ring round the player for a Bot to appear on, or −1. Keeping apart from the
   * other Bots counts most, then being out of sight, then lying on the wanted side of the player: mostly
   * ahead and beside, so new streets hold Bots, and sometimes behind.
   */
  function spawnNode(player: Actor, moved: Bot | null = null): number {
    const ahead = random() < AHEAD_SHARE;
    // The last Bots stay inside the distance they are moved back from.
    const far = closing ? LAST_FEW_AWAY - 20 : SPAWN_FAR;
    let best = -1;
    let bestRank = -1;
    let rays = 0;
    let node = Math.floor(random() * nav.nodes);
    // A stride prime to the node count visits every node once.
    const stride = nav.nodes % 1009 ? 1009 : 1013;
    for (let k = 0; k < nav.nodes && rays < 32 && bestRank < 7; k++, node = (node + stride) % nav.nodes) {
      if (!allowed[node] || nav.distance[node] === Infinity) continue;
      const dx = roads.x[node] - player.x;
      const dz = roads.z[node] - player.z;
      const away = Math.hypot(dx, dz);
      if (away < SPAWN_NEAR || away > far) continue;
      const side = dx * heading.x + dz * heading.z >= 0 === ahead ? 1 : 0;
      let rank = (apart(roads.x[node], roads.z[node], moved) ? 4 : 0) + side;
      // Only a node that could still win is worth a ray.
      if (rank + 2 <= bestRank) continue;
      rays++;
      // A thin trunk in the way does not hide a Bot.
      const wall = query.raycast(player.x, EYE_HEIGHT, player.z, dx, 0, dz, away);
      if (wall && wall.kind !== HIT_TRUNK) rank += 2;
      if (rank <= bestRank) continue;
      best = node;
      bestRank = rank;
    }
    return best;
  }

  /** Puts a Bot on a road node, patrolling away from it. */
  function enter(bot: Bot, node: number) {
    bot.x = bot.lastX = roads.x[node];
    bot.z = bot.lastZ = roads.z[node];
    bot.from = node;
    bot.node = nav.any(node, random(), -1, allowed);
    bot.mode = 'patrol';
    bot.alertTimer = bot.pause = bot.since = bot.seen = bot.stride = bot.flash = bot.look = 0;
    bot.visible = bot.homing = false;
    bot.prey = -1;
    bot.cooldown = level.interval;
    bot.yaw = Math.atan2(bot.x - roads.x[bot.node], bot.z - roads.z[bot.node]);
    bot.posted = false;
  }

  function living() {
    let count = 0;
    for (let i = 0; i < MAX_BOTS; i++) if (bots[i].alive) count++;
    return count;
  }

  const field: Field = {
    bots,
    tally: state,
    alive: living,
    enlist(x, z, kind, post, yaw) {
      if (living() >= Math.min(level.alive, MAX_BOTS)) return false;
      const bot = bots.find((b) => !b.alive && b.dying < 0) ?? bots.find((b) => !b.alive)!;
      bot.kind = kind;
      bot.variant = nextVariant();
      bot.health = level.health * BOT_KINDS[kind].health;
      bot.alive = true;
      bot.dying = -1;
      bot.side = random() < 0.5 ? -1 : 1;
      bot.x = bot.lastX = x;
      bot.z = bot.lastZ = z;
      bot.from = -1;
      bot.node = 0;
      bot.mode = 'patrol';
      bot.alertTimer = bot.pause = bot.since = bot.seen = bot.stride = bot.flash = bot.look = bot.leg = 0;
      bot.visible = bot.homing = false;
      bot.prey = -1;
      bot.cooldown = level.interval;
      bot.yaw = yaw;
      bot.posted = true;
      bot.holdX = post.x;
      bot.holdZ = post.z;
      // A post stood on at the start has nothing to walk.
      bot.via = post.x === x && post.z === z ? [] : post.via;
      state.sent++;
      return true;
    },
    redirect(bot, to, via) {
      bot.posted = true;
      bot.holdX = to.x;
      bot.holdZ = to.z;
      bot.via = via ? [via] : [];
      bot.leg = 0;
      bot.mode = 'alert';
    },
    barred: (x0, z0, x1, z1) => query.barred(x0, z0, x1, z1),
    supply(kind, x, z) {
      const p = pickups.find((k) => !k.active);
      if (!p) return;
      p.kind = kind;
      p.active = true;
      p.x = x;
      p.z = z;
      p.life = Infinity;
    },
    rejoin: (player) => squad.rejoin(player),
    get squad() {
      return squad.mates;
    },
    join: (id, player, own) => squad.add(id, player, own),
    announce: (objective) => events.add(EVENT.objective, objective),
    win: () => end(true),
    lose: () => end(false),
  };

  /** A story ends. */
  function end(won: boolean) {
    if (state.status !== 'fighting') return;
    state.status = 'over';
    state.won = won;
    state.scoped = false;
    events.add(won ? EVENT.won : EVENT.over, state.wave);
  }

  /**
   * The variant fewest of the Bots in play wear, so the three stay evenly mixed; ties go round in turn. No
   * random numbers, so a seeded fight plays out as before.
   */
  function nextVariant(): BotVariant {
    let best: BotVariant = BOT_VARIANTS[0];
    let fewest = Infinity;
    for (let k = 0; k < BOT_VARIANTS.length; k++) {
      const variant = BOT_VARIANTS[(state.sent + k) % BOT_VARIANTS.length];
      let count = 0;
      for (const bot of bots) if ((bot.alive || bot.dying >= 0) && bot.variant === variant) count++;
      if (count < fewest) [best, fewest] = [variant, count];
    }
    return best;
  }

  function spawn(player: Actor) {
    const bot = bots.find((b) => !b.alive && b.dying < 0);
    if (!bot) return;
    const node = spawnNode(player);
    if (node < 0) return;
    bot.kind = botKind(state.wave, state.sent);
    bot.variant = nextVariant();
    bot.health = level.health * BOT_KINDS[bot.kind].health;
    bot.alive = true;
    bot.side = random() < 0.5 ? -1 : 1;
    enter(bot, node);
    state.sent++;
  }

  /** Moves Bots the player has left far behind, and cannot see, back round the player. */
  function recycle(player: Actor) {
    const limit = closing ? LAST_FEW_AWAY : RECYCLE_AWAY;
    for (let i = 0; i < MAX_BOTS; i++) {
      const bot = bots[i];
      if (!bot.alive || bot.posted) continue;
      const dx = bot.x - player.x;
      const dz = bot.z - player.z;
      const away = Math.hypot(dx, dz);
      if (away <= limit) continue;
      const wall = query.raycast(player.x, EYE_HEIGHT, player.z, dx, 0, dz, away);
      if (!wall || wall.kind === HIT_TRUNK) continue;
      const node = spawnNode(player, bot);
      if (node >= 0) enter(bot, node);
    }
  }

  /** At the end of a street, a patrol picks its way on; the last Bots of a wave head for the player. */
  function roam(bot: Bot, away: number) {
    const here = bot.node;
    let next = closing && away > CLOSE_TO ? nav.closer(here) : here;
    // No road leads nearer: a Bot closing in leaves it and hunts the player down.
    if (next === here && closing && away > CLOSE_TO && nav.distance[here] !== Infinity) return alert(bot);
    if (next === here) next = nav.any(here, random(), bot.from, allowed);
    bot.from = here;
    bot.node = next;
    if (!closing && nav.degree(here) > 2 && random() < PAUSE_CHANCE)
      bot.pause = PAUSE.least + random() * (PAUSE.most - PAUSE.least);
  }

  /** Shoots at the player, or at the squadmate in place `mate`. */
  function shoot(bot: Bot, player: Actor, mate: number, dx: number, dz: number, away: number) {
    const kind = BOT_KINDS[bot.kind];
    const prey = mate >= 0 ? squad.mates[mate] : null;
    bot.cooldown = level.interval * kind.interval * (0.75 + random() * 0.5);
    bot.flash = 0.06;
    const far = bot.kind === 3 ? Math.min(1, 0.6 + 12 / away) : Math.min(1, 0.45 + 5.5 / away);
    const low = state.prone ? 0.55 : state.crouched ? 0.75 : air.rise ? 0.8 : 1;
    // Peeking shows less of the body; a squadmate moves about and is harder still to hit.
    const exposed = prey
      ? prey.crouched
        ? 0.55
        : 0.8
      : low * (sprinting ? 0.75 : 1) * (Math.abs(player.lean) > 0.2 ? 0.8 : 1);
    const hit = random() < level.accuracy * kind.accuracy * far * exposed;
    const gx = bot.x + (dx / away) * 0.6;
    const gz = bot.z + (dz / away) * 0.6;
    const at = prey ?? headOf(player);
    const eye = prey ? eyeOf(prey) : player.eye;
    // Shield walls take the bullets meant for the player or the Squad.
    for (let i = 0; i < MAX_WALLS; i++) {
      const w = walls[i];
      if (w.active && segmentsCross(gx, gz, at.x, at.z, w.ax, w.az, w.bx, w.bz)) {
        const mx = (w.ax + w.bx) / 2;
        const mz = (w.az + w.bz) / 2;
        events.add(EVENT.enemyShot, bot.kind, gx, 1.35, gz, mx, 1.2, mz);
        return hurtWall(w, level.damage * kind.damage);
      }
    }
    const wide = hit ? 0 : (random() - 0.5) * 2.4;
    const tx = at.x - (dz / away) * wide;
    const tz = at.z + (dx / away) * wide;
    events.add(EVENT.enemyShot, bot.kind, gx, 1.35, gz, tx, hit ? eye - 0.35 : eye + 0.2, tz);
    if (!hit) return;
    if (prey) squad.damage(mate, level.damage * kind.damage);
    else hurtPlayer(level.damage * kind.damage, bot.x, bot.z);
  }

  /** No wall, smoke or Shield Wall between the Bot's eyes and a head at (x, y, z). */
  function inSight(bot: Bot, x: number, y: number, z: number): boolean {
    const flat = Math.hypot(x - bot.x, z - bot.z);
    return !query.raycast(bot.x, 1.5, bot.z, x - bot.x, y - 1.5, z - bot.z, flat) && !screened(bot.x, bot.z, x, z);
  }

  /** Whether the Bot sees the one it fights: a squadmate, or the player's head. */
  function seesPrey(bot: Bot, player: Actor): boolean {
    if (bot.prey >= 0) {
      const mate = squad.mates[bot.prey];
      return inSight(bot, mate.x, eyeOf(mate), mate.z);
    }
    const at = headOf(player);
    return inSight(bot, at.x, player.eye, at.z);
  }

  function think(bot: Bot, player: Actor, dt: number) {
    const kind = BOT_KINDS[bot.kind];
    if (bot.prey >= 0 && !standing(squad.mates[bot.prey])) {
      bot.prey = -1;
      bot.visible = false;
    }
    bot.look -= dt;
    if (bot.look <= 0) {
      bot.look = 0.2 + random() * 0.1;
      const near = Math.hypot(player.x - bot.x, player.z - bot.z);
      // A sentry not yet roused only sees what comes near its post.
      const sight = bot.posted && bot.mode === 'patrol' ? Math.min(kind.sight, SENTRY_SIGHT) : kind.sight;
      bot.prey = -1;
      bot.visible = near < sight && seesPrey(bot, player);
      bot.prey = squad.prey(bot, bot.visible ? near : Infinity, sight);
      if (bot.prey >= 0) bot.visible = true;
      if (bot.visible) alert(bot, true);
    }
    // It fights the one it sees, and hunts the player.
    const at = bot.prey >= 0 ? squad.mates[bot.prey] : player;
    const dx = at.x - bot.x;
    const dz = at.z - bot.z;
    const away = Math.hypot(dx, dz) || 1e-6;
    bot.seen = bot.visible ? bot.seen + dt : Math.max(0, bot.seen - dt);
    if (bot.mode === 'alert') {
      if (bot.visible || away <= LOST_AWAY) bot.alertTimer = LOST_SECONDS;
      else if ((bot.alertTimer -= dt) <= 0) {
        bot.mode = 'patrol';
        bot.from = -1;
        bot.homing = false;
      }
    }
    let pace = 1;
    let mx = 0;
    let mz = 0;
    let walking = false;
    if (bot.posted) {
      const travelling = bot.leg < bot.via.length;
      const gx = (travelling ? bot.via[bot.leg].x : bot.holdX) - bot.x;
      const gz = (travelling ? bot.via[bot.leg].z : bot.holdZ) - bot.z;
      const left = Math.hypot(gx, gz);
      if (travelling && left < 0.9) bot.leg++;
      // Under fire it stays near its post, stepping about; otherwise it walks back to it.
      walking = left > (travelling || !bot.visible ? 0.8 : POST_ROOM);
      if (walking) {
        mx = gx / left;
        mz = gz / left;
        pace = travelling ? 1 : PATROL_PACE;
      } else if (bot.visible) {
        const aside = bot.kind === 1 ? 0.6 : 0.35;
        mx = (-dz / away) * bot.side * aside;
        mz = (dx / away) * bot.side * aside;
      }
    } else if (bot.visible && away < kind.keep + 12) {
      // Hold the range and keep stepping aside.
      const toward = away > kind.keep ? 0.8 : away < kind.keep * 0.45 ? -0.7 : 0;
      const aside = bot.kind === 1 ? 0.7 : 0.4;
      mx = (dx / away) * toward + (-dz / away) * bot.side * aside;
      mz = (dz / away) * toward + (dx / away) * bot.side * aside;
    } else if (bot.mode === 'patrol') {
      pace = closing ? CLOSING_PACE : PATROL_PACE;
      if (bot.pause > 0) {
        bot.pause -= dt;
        // Standing about is not being held up.
        bot.since = 0;
        bot.lastX = bot.x;
        bot.lastZ = bot.z;
      } else {
        if (Math.hypot(roads.x[bot.node] - bot.x, roads.z[bot.node] - bot.z) < 0.9) roam(bot, away);
        const length = Math.hypot(roads.x[bot.node] - bot.x, roads.z[bot.node] - bot.z) || 1;
        mx = (roads.x[bot.node] - bot.x) / length;
        mz = (roads.z[bot.node] - bot.z) / length;
      }
    } else {
      // It keeps to the last stretch while the path still ends at the same node, however far it has walked
      // from there; once the path moves on, it goes back to that node and takes the road again.
      if (bot.homing) bot.homing = nav.closer(bot.node) === bot.node;
      if (!bot.homing && Math.hypot(roads.x[bot.node] - bot.x, roads.z[bot.node] - bot.z) < 0.9) {
        const next = nav.closer(bot.node);
        bot.homing = next === bot.node;
        bot.node = next;
      }
      const straight = bot.visible || bot.homing;
      const tx = straight ? at.x : roads.x[bot.node];
      const tz = straight ? at.z : roads.z[bot.node];
      const length = Math.hypot(tx - bot.x, tz - bot.z) || 1;
      mx = (tx - bot.x) / length;
      mz = (tz - bot.z) / length;
    }
    if (away < 2 && bot.mode === 'alert') mx = mz = 0;
    const step = level.speed * kind.speed * pace * dt;
    const fromX = bot.x;
    const fromZ = bot.z;
    if (mx || mz) {
      query.moveCircle(bot, mx * step, mz * step, BOT_RADIUS, bot);
      for (let i = 0; i < MAX_WALLS; i++) {
        const w = walls[i];
        if (w.active && distanceToSegment(bot.x, bot.z, w.ax, w.az, w.bx, w.bz) < BOT_RADIUS + 0.1) {
          bot.x = fromX;
          bot.z = fromZ;
        }
      }
    }
    bot.stride += Math.hypot(bot.x - fromX, bot.z - fromZ);
    bot.since += dt;
    if (bot.since > 1.5) {
      // Held up: change sides, or try another road.
      if ((mx || mz) && Math.hypot(bot.x - bot.lastX, bot.z - bot.lastZ) < 0.8) {
        bot.side = -bot.side;
        if (bot.posted) {
          // Stuck on the way: skip a point, or make do with where it stands.
          if (bot.leg < bot.via.length) bot.leg++;
          else if (walking) [bot.holdX, bot.holdZ] = [bot.x, bot.z];
        } else if (bot.mode === 'patrol' && bot.from >= 0) {
          // A patrol goes back the way it came.
          const back = bot.from;
          bot.from = bot.node;
          bot.node = back;
        } else {
          bot.homing = false;
          bot.node =
            nav.distance[bot.node] === Infinity ? nav.nearest(bot.x, bot.z) : nav.any(bot.node, random());
        }
      } else if (bot.visible && random() < 0.5) bot.side = -bot.side;
      bot.since = 0;
      bot.lastX = bot.x;
      bot.lastZ = bot.z;
    }
    // An alert Bot that stands faces the player; a patrol keeps looking the way it was.
    if (bot.visible || (bot.mode === 'alert' && !(mx || mz))) bot.yaw = Math.atan2(-dx, -dz);
    else if (mx || mz) bot.yaw = Math.atan2(-mx, -mz);

    bot.cooldown -= dt;
    bot.flash = Math.max(0, bot.flash - dt);
    const reaction = level.reaction * (bot.kind === 3 ? 1.8 : 1);
    if (bot.visible && bot.seen >= reaction && bot.cooldown <= 0 && clock >= volley) {
      // The last look may be a moment old: cover or smoke since then holds the shot.
      if (seesPrey(bot, player)) {
        shoot(bot, player, bot.prey, dx, dz, away);
        if (level.volley) volley = clock + level.interval / level.volley;
      } else bot.visible = false;
    }
  }

  /** Keeps Bots from standing in each other. */
  function spread() {
    for (let i = 0; i < MAX_BOTS; i++) {
      const a = bots[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < MAX_BOTS; j++) {
        const b = bots[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const away = Math.hypot(dx, dz);
        if (away >= BOT_RADIUS * 2 || away < 1e-4) continue;
        const push = (BOT_RADIUS * 2 - away) / 2 / away;
        query.moveCircle(a, -dx * push, -dz * push, BOT_RADIUS, a);
        query.moveCircle(b, dx * push, dz * push, BOT_RADIUS, b);
      }
    }
  }

  function burst(p: Projectile, player: Actor) {
    p.active = false;
    if (p.kind === 'molotov') return settle('fire', p.x, p.z, FIRE.radius, FIRE.seconds);
    if (p.kind === 'smoke') return settle('smoke', p.x, p.z, SMOKE.radius, SMOKE.seconds);
    explode(player, p.x, Math.max(0.2, p.y), p.z, p.damage, p.blast, p.enemy);
  }

  function fly(p: Projectile, player: Actor, dt: number) {
    p.life -= dt;
    if (p.kind === 'shell') {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y = 0.3;
      if (p.life <= 0) burst(p, player);
      return;
    }
    if (p.kind !== 'rocket') p.vy -= 9.8 * dt;
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    const wall = speed > 0.01 ? query.raycast(p.x, p.y, p.z, p.vx, p.vy, p.vz, speed * dt + 0.1) : null;
    if (p.kind === 'rocket') {
      let struck = wall !== null || p.y + p.vy * dt <= 0.05 || p.life <= 0 || solidShield(p, dt);
      for (let i = 0; i < MAX_BOTS && !struck; i++) {
        const b = bots[i];
        struck = b.alive && p.y < BOT_HEIGHT && Math.hypot(b.x - p.x, b.z - p.z) < 0.8;
      }
      if (struck) return burst(p, player);
    } else if (wall) {
      // A Molotov breaks on the wall; the others bounce off it, losing most of the speed.
      if (p.kind === 'molotov') return burst(p, player);
      const into = 2 * (p.vx * wall.nx + p.vz * wall.nz);
      p.vx = (p.vx - into * wall.nx) * 0.4;
      p.vz = (p.vz - into * wall.nz) * 0.4;
    }
    if (!wall) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    if (p.kind === 'rocket') return;
    if (p.y < 0.1) {
      p.y = 0.1;
      if (p.kind === 'molotov') return burst(p, player);
      p.vy = Math.abs(p.vy) > 1.5 ? -p.vy * 0.35 : 0;
      p.vx *= 0.7;
      p.vz *= 0.7;
    }
    if (p.life <= 0) burst(p, player);
  }

  function solidShield(p: Projectile, dt: number): boolean {
    for (let i = 0; i < MAX_WALLS; i++) {
      const w = walls[i];
      if (
        w.active &&
        p.y < WALL.height &&
        segmentsCross(p.x, p.z, p.x + p.vx * dt, p.z + p.vz * dt, w.ax, w.az, w.bx, w.bz)
      ) {
        return true;
      }
    }
    return false;
  }

  function areas(player: Actor, dt: number) {
    burn -= dt;
    const tick = burn <= 0;
    if (tick) burn = 0.25;
    for (let i = 0; i < MAX_ZONES; i++) {
      const zone = zones[i];
      if (!zone.active) continue;
      zone.life -= dt;
      if (zone.life <= 0) zone.active = false;
      if (zone.kind !== 'fire' || !tick) continue;
      for (let k = 0; k < MAX_BOTS; k++) {
        const bot = bots[k];
        if (bot.alive && Math.hypot(bot.x - zone.x, bot.z - zone.z) < zone.radius) {
          hurtBot(bot, FIRE.perSecond * 0.25, false);
        }
      }
      if (Math.hypot(player.x - zone.x, player.z - zone.z) < zone.radius) {
        hurtPlayer(FIRE.perSecond * 0.1, zone.x, zone.z);
      }
    }
    for (let i = 0; i < MAX_WALLS; i++) {
      const w = walls[i];
      if (w.active && (w.life -= dt) <= 0) w.active = false;
    }
    for (let i = 0; i < MAX_PICKUPS; i++) {
      const p = pickups[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) p.active = false;
      else if (Math.hypot(player.x - p.x, player.z - p.z) < PICKUP_REACH) take(p);
    }
  }

  function take(p: Pickup) {
    if (p.kind === 'health') {
      if (state.health >= PLAYER_HEALTH) return;
      state.health = Math.min(PLAYER_HEALTH, state.health + 35);
    } else if (p.kind === 'armor') {
      if (state.armor >= ARMOR.most) return;
      state.armor = Math.min(ARMOR.most, state.armor + ARMOR.pickup);
    } else {
      // A round or two for the heavy weapons, and one more to throw.
      state.reserve[WEAPON.rpg]++;
      state.reserve[WEAPON.mortar]++;
      state.throws[state.throwKind]++;
    }
    p.active = false;
    events.add(EVENT.pickup, p.kind === 'health' ? 0 : p.kind === 'armor' ? 1 : 2, p.x, 0.5, p.z);
  }

  /** The enemy calls an airstrike on where the player stands, never near a Neutral Site. */
  function raid(player: Actor, dt: number) {
    const call = state.raid;
    if (call.warning > 0) {
      call.warning = Math.max(0, call.warning - dt);
      if (call.warning) return;
      for (let k = 0; k < RAID.shells; k++) {
        const shell = launch(
          'shell',
          call.x + (random() - 0.5) * RAID.scatter,
          2,
          call.z + (random() - 0.5) * RAID.scatter,
          0.4 + k * 0.25,
        );
        if (!shell) break;
        shell.damage = RAID.damage;
        shell.blast = RAID.blast;
        shell.enemy = true;
      }
      return;
    }
    if (state.status !== 'fighting' || state.wave < level.raidFrom) return;
    raidIn -= dt;
    if (raidIn > 0) return;
    raidIn = level.raid * (0.8 + random() * 0.4);
    if (neutral.some((n) => Math.hypot(n.x - player.x, n.z - player.z) < NEUTRAL_GAP + RAID.scatter)) return;
    call.x = player.x;
    call.z = player.z;
    call.warning = RAID.warning;
    events.add(EVENT.incoming, RAID.warning, call.x, 0, call.z);
  }

  /** The waves: a break, then Bots sent in a few at a time until none is left. */
  function waves(player: Actor, alive: number, dt: number) {
    if (state.status === 'break') {
      state.pause -= dt;
      if (state.pause <= 0) startWave(player);
      return;
    }
    spawnIn -= dt;
    if (state.sent < state.total && alive < level.alive && spawnIn <= 0) {
      spawnIn = SPAWN_EVERY;
      spawn(player);
    }
    if (state.sent >= state.total && !alive) {
      state.status = 'break';
      state.pause = BREAK_SECONDS;
      state.score += 500 * state.wave;
      state.health = Math.min(PLAYER_HEALTH, state.health + 40);
      squad.heal(40);
      restock();
      events.add(EVENT.cleared, state.wave);
    }
  }

  function startWave(player: Actor) {
    squad.rejoin(player);
    state.wave++;
    state.total = level.bots + level.more * (state.wave - 1);
    state.sent = 0;
    state.status = 'fighting';
    spawnIn = 0;
    events.add(EVENT.wave, state.wave);
  }

  function restock() {
    for (let i = 0; i < WEAPONS.length; i++) {
      state.ammo[i] = WEAPONS[i].magazine;
      state.reserve[i] = WEAPONS[i].reserve;
    }
    for (let i = 0; i < THROWS.length; i++) state.throws[i] = THROWS[i].carried;
    state.medkits = MEDKIT.carried;
    state.walls = WALL.carried;
    state.reloading = 0;
  }

  function clear() {
    for (const bot of bots) {
      bot.alive = false;
      bot.dying = -1;
    }
    for (const list of [projectiles, zones, walls, pickups]) for (const item of list) item.active = false;
    squad.clear();
    state.revivable = -1;
    events.clear();
    queued.fire = false;
    queued.actions = 0;
    queued.weapon = queued.sight = -1;
    cooldown = throwing = calm = retarget = burn = clock = volley = state.raid.warning = 0;
    closing = false;
    raidIn = level.raid * 0.5;
    state.onTarget = state.blocked = state.scoped = state.holstered = state.crouched = state.prone = false;
    air.rise = air.climb = state.lean = 0;
    state.healing = state.reloading = state.streak = state.uav = state.strikes = state.armor = 0;
  }

  return {
    state,
    bots,
    projectiles,
    zones,
    walls,
    pickups,
    events,
    botsLeft,
    squad: squad.mates,
    /** Whether nothing hides `bot` from (x, y, z): no building, trunk, smoke or Shield Wall. */
    seen: clearly,
    /** The health `bot` started with. */
    fullHealth: (bot: Bot) => level.health * BOT_KINDS[bot.kind].health,
    /** The story being fought, or null in the waves. */
    get mission(): MissionStatus | null {
      return state.status === 'off' ? null : (mission?.status ?? null);
    },
    /**
     * A new battle. `options.squad` joins beside the player at `options.around`; `onBledOut` hears of each
     * squadmate that bleeds out. A `mission` is fought in place of the waves.
     */
    start(
      difficulty: Difficulty,
      options?: {
        squad: readonly OperatorId[];
        around: Actor;
        onBledOut?: (id: OperatorId) => void;
        mission?: Mission;
      },
    ) {
      mission = options?.mission ?? null;
      level = mission?.level ?? LEVELS[difficulty];
      clear();
      state.difficulty = difficulty;
      state.won = false;
      state.wave = state.score = state.kills = state.total = state.sent = state.throwKind = 0;
      state.squadKills = state.revives = 0;
      state.health = PLAYER_HEALTH;
      state.weapon = WEAPON.m4;
      state.previous = WEAPON.pistol;
      restock();
      state.status = 'break';
      state.pause = FIRST_BREAK;
      if (options) {
        const heard = (id: OperatorId) => {
          options.onBledOut?.(id);
          mission?.bledOut?.(field, id);
        };
        squad.start(difficulty, options.squad, options.around, heard, mission?.trail);
      }
      if (!mission) return;
      // A story starts at once, as its first wave.
      state.status = 'fighting';
      state.wave = 1;
      state.pause = 0;
      mission.begin(field);
    },
    /** Brings `id` into the battle beside the player; false when it is in already or there is no place. */
    addSquadmate(id: OperatorId, around: Actor): boolean {
      return state.status !== 'off' && state.status !== 'over' && squad.add(id, around);
    },
    /** Damage to the squadmate in place `i`, as Bot fire and enemy shells do. */
    damageSquadmate(i: number, amount: number) {
      squad.damage(i, amount);
    },
    stop() {
      clear();
      state.status = 'off';
      state.won = false;
      mission = null;
    },
    /** Takes the one-off commands of a frame, held until the next step. */
    command(intent: Intent) {
      queued.fire ||= intent.fire;
      queued.actions |= intent.actions;
      if (intent.weapon >= 0) queued.weapon = intent.weapon;
      if (intent.sight >= 0) queued.sight = intent.sight;
    },
    /** One Sim Loop step. */
    step(player: Actor, intent: Intent, dt: number) {
      if (state.status === 'off' || state.status === 'over') return;
      moving = intent.right !== 0 || intent.forward !== 0;
      sprinting = moving && intent.sprint && !state.crouched && !state.prone;
      const walked = Math.hypot(player.x - stood.x, player.z - stood.z);
      const walking = moving && walked > 1e-4;
      heading.x = walking ? (player.x - stood.x) / walked : -Math.sin(player.yaw);
      heading.z = walking ? (player.z - stood.z) / walked : -Math.cos(player.yaw);
      stood.x = player.x;
      stood.z = player.z;
      clock += dt;
      closing = state.status === 'fighting' && botsLeft() <= LAST_FEW;
      retarget -= dt;
      if (retarget <= 0) {
        retarget = 0.5;
        nav.target(player.x, player.z);
        recycle(player);
      }
      state.revivable = squad.step(player, intent.revive, dt);
      weapons(player, intent, dt);
      for (let i = 0; i < MAX_PROJECTILES; i++) if (projectiles[i].active) fly(projectiles[i], player, dt);
      areas(player, dt);
      raid(player, dt);
      let alive = 0;
      for (let i = 0; i < MAX_BOTS; i++) {
        const bot = bots[i];
        if (bot.alive) {
          alive++;
          think(bot, player, dt);
        } else if (bot.dying >= 0) {
          bot.dying += dt;
          if (bot.dying > BODY_SECONDS) bot.dying = -1;
        }
      }
      spread();
      // A Bot's shot or the player's own blast may have ended the fight.
      if ((state.status as CombatState) === 'over') return;
      state.uav = Math.max(0, state.uav - dt);
      calm += dt;
      if (level.regen && calm > level.calm)
        state.health = Math.min(PLAYER_HEALTH, state.health + level.regen * dt);
      if (mission) mission.step(field, player, dt, intent.revive && state.revivable < 0);
      else waves(player, alive, dt);
    },
  };
}

export type Combat = ReturnType<typeof createCombat>;
