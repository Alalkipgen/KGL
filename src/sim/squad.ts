/**
 * The Squad: the Playable Characters the player did not pick, fighting beside them in Wave Survival.
 * Squadmates hold a loose formation off the player's flanks, out of the camera's way and the line of fire,
 * take low cover, fire on Bots they see and never on the player. With none in sight and an enemy near, they
 * step out a few metres to find an angle on it; hurt, they fall back behind cover until they recover. At no
 * health one is DOWN until the player holds REVIVE beside it, or it bleeds out. The one a story cannot lose
 * stays close and never goes looking.
 */
import { distanceToSegment, segmentsCross } from '../geo/segments';
import type { WorldQuery } from '../world/world-query';
import type { Bot, Wall } from './combat';
import { EVENT, type CombatEvents } from './events';
import type { createNav } from './nav';
import { CROUCH_EYE, EYE_HEIGHT, type Actor } from './sim-loop';
import { WEAPON, type Difficulty } from './weapons';

export const OPERATORS = ['john', 'peter', 'samuel', 'dedee'] as const;
export type OperatorId = (typeof OPERATORS)[number];
/** The Playable Characters the player did not pick. */
export const squadFor = (player: OperatorId): OperatorId[] => OPERATORS.filter((id) => id !== player);
export const MAX_SQUAD = 3;
export const MATE_HEALTH = 100;
export const REVIVE_REACH = 2.8;
export const REVIVE_SECONDS = 3;
export const REVIVE_HEALTH = 60;
/** Seconds a DOWN squadmate has before it bleeds out. */
export const BLEED_SECONDS: Record<Difficulty, number> = { easy: 20, normal: 20, hard: 15 };

const RADIUS = 0.4;
/** Formation places, metres to the right of the player and ahead of them. */
const SLOTS = [
  [-2.8, -0.5],
  [3.2, 0.6],
  [-4.4, 2.2],
] as const;
/** A place behind a wall is pulled in towards the player by these shares. */
const PULLS = [1, 0.65, 0.35] as const;
/** Half the width, and the reach behind and ahead, of the strip kept clear for the camera and the aim. */
const CLEAR = { side: 1.4, behind: 6, ahead: 5 };
const ENGAGE = 32;
const SHOT = { damage: 11, accuracy: 0.38, head: 0.08, burst: 3, gap: 0.12, rest: 1.5, react: 0.6 };
/** Seconds unhurt before health comes back, and how much a second. */
const REGEN = { after: 5, rate: 6 };
/** Further than this from the player, a squadmate is brought back beside them. */
const LEASH = 45;
/** The player's last steps, kept for squadmates to follow round walls: how many, and metres apart. */
const TRAIL = { steps: 40, every: 1.2 };
/** Within this of the player a Bot is worth finding a line on. */
const THREAT = 35;
/**
 * Spots tried for an angle round cover, metres to either side of the line from the player to the threat and
 * along it: all within a few metres of the player.
 */
const FLANKS = [
  { side: 3.5, ahead: 0 },
  { side: 5, ahead: 0 },
  { side: 4, ahead: 2.5 },
  { side: 6.5, ahead: 1 },
  { side: 7.4, ahead: -0.5 },
  { side: 4.5, ahead: -2.5 },
  { side: 5.5, ahead: 4 },
] as const;
/** A flanker's spot further than `spot` from the player, or itself further than `self`, is given up. */
const TETHER = { spot: 10, self: 12 };
/** Metres of extra walk that cover at a spot is worth. */
const COVER_WORTH = 3;
/** Metres a spot keeps from the other squadmates. */
const APART = 2;
/** Seconds between looks for an angle or a hiding place, and the least an angle is held. */
const PROBE = 0.9;
const HOLD = 5;
/** Health a squadmate falls back at, and what it needs to come forward again. */
const RETREAT = { at: 45, until: 70 };

export interface Mate {
  id: OperatorId;
  /** Part of the fight: false in an unfilled place. */
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  health: number;
  down: boolean;
  /** Seconds of bleed-out left while DOWN. */
  bleed: number;
  /** Bled out: lies where it fell until the next wave. */
  lost: boolean;
  /** Seconds REVIVE has been held on it. */
  revive: number;
  crouched: boolean;
  /** The Bot it fights, or −1. */
  target: number;
  /** Seconds it has had that Bot, to its next shot, and since it was last hit. */
  seen: number;
  cooldown: number;
  calm: number;
  burst: number;
  /** Seconds left of its muzzle flash. */
  flash: number;
  look: number;
  moving: boolean;
  /** The road node it walks round a wall by, or −1. */
  node: number;
  /** A low-cover spot it holds, when `covered`, and seconds until it looks for one again. */
  covered: boolean;
  coverX: number;
  coverZ: number;
  covering: number;
  since: number;
  lastX: number;
  lastZ: number;
  /** Metres walked, for the leg swing. */
  stride: number;
  /** Hurt, it falls back until recovered. */
  retreating: boolean;
  /** Seconds left of an angle it holds at (flankX, flankZ), on the Bot `threat`. */
  flanking: number;
  flankX: number;
  flankZ: number;
  threat: number;
  /** Seconds until it looks for an angle or a hiding place again. */
  probe: number;
  /** Seconds of bleed-out of its own, or 0 for the difficulty's. */
  limit: number;
  /** Points to walk before falling into formation, and the one it heads for. */
  way: readonly { x: number; z: number }[];
  leg: number;
  /** Held captive: shown, but not yet in the Squad. */
  captive?: boolean;
}

// prettier-ignore
const blank = (id: OperatorId): Mate => ({
  id, active: false, x: 0, z: 0, yaw: 0, health: MATE_HEALTH, down: false, bleed: 0, lost: false, revive: 0,
  crouched: false, target: -1, seen: 0, cooldown: 0, calm: 0, burst: 0, flash: 0, look: 0, moving: false,
  node: -1, covered: false, coverX: 0, coverZ: 0, covering: 0, since: 0, lastX: 0, lastZ: 0, stride: 0,
  retreating: false, flanking: 0, flankX: 0, flankZ: 0, threat: -1, probe: 0, limit: 0, way: [], leg: 0,
});

/** `id` held captive at `at`: a crouched figure that nothing moves or harms. */
export const captiveOf = (id: OperatorId, at: { x: number; z: number; yaw: number }): Mate => ({
  ...blank(id), active: true, captive: true, crouched: true, x: at.x, z: at.z, yaw: at.yaw,
});

/** On its feet and in the fight. */
export const standing = (mate: Mate) => mate.active && !mate.down && !mate.lost;
export const eyeOf = (mate: Mate) => (mate.crouched ? CROUCH_EYE : EYE_HEIGHT);

interface SquadDeps {
  query: Pick<WorldQuery, 'moveCircle' | 'raycast' | 'isBlocked' | 'barred'>;
  nav: ReturnType<typeof createNav>;
  roads: { x: ArrayLike<number>; z: ArrayLike<number> };
  random: () => number;
  events: CombatEvents;
  bots: readonly Bot[];
  walls: readonly Wall[];
  /** Where REVIVE count goes. */
  tally: { revives: number };
  screened: (ax: number, az: number, bx: number, bz: number) => boolean;
  /** Whether a Bot sees (x, y, z), past walls, smoke and Shield Walls. */
  inSight: (bot: Bot, x: number, y: number, z: number) => boolean;
  /** A squadmate's bullet hits a Bot. */
  hit: (bot: Bot, damage: number, head: boolean) => void;
  /** A squadmate's shot is heard at (x, z). */
  heard: (x: number, z: number) => void;
}

export function createSquad(deps: SquadDeps) {
  const { query, nav, roads, random, events, bots, walls, tally, screened, inSight, hit, heard } = deps;
  const mates: Mate[] = Array.from({ length: MAX_SQUAD }, () => blank('john'));
  /** The way the formation faces. */
  let formation = 0;
  let bleedFor = BLEED_SECONDS.normal;
  let bledOut: ((id: OperatorId) => void) | undefined;
  const spot = { x: 0, z: 0 };
  /** The Bots nearest to being a threat to the player, best first, and how each ranks. */
  const foes = new Int32Array(3);
  const foeRanks = new Float64Array(3);
  /** Whether a squadmate has looked for an angle or a hiding place this step. */
  let probed = false;
  /** The player's trail, a ring of `crumbs` steps ending before `head`; empty when not `trailing`. */
  const trail = Array.from({ length: TRAIL.steps }, () => ({ x: 0, z: 0 }));
  let head = 0;
  let crumbs = 0;
  let trailing = false;

  function drop(player: Actor) {
    const last = trail[(head + TRAIL.steps - 1) % TRAIL.steps];
    if (crumbs && Math.hypot(player.x - last.x, player.z - last.z) < TRAIL.every) return;
    trail[head].x = player.x;
    trail[head].z = player.z;
    head = (head + 1) % TRAIL.steps;
    crumbs = Math.min(TRAIL.steps, crumbs + 1);
  }

  /** The newest step of the player's trail that `mate` can walk straight to, or undefined. */
  function crumb(mate: Mate) {
    for (let k = 1; k <= crumbs; k++) {
      const c = trail[(head + TRAIL.steps - k) % TRAIL.steps];
      if (Math.hypot(c.x - mate.x, c.z - mate.z) > 0.5 && !query.barred(mate.x, mate.z, c.x, c.z)) return c;
    }
  }

  /** The formation place `i` in `spot`, pulled in where a wall is in the way, or when `tight`. */
  function slot(i: number, player: Actor, tight = false) {
    const [right, ahead] = SLOTS[i];
    const fx = -Math.sin(formation);
    const fz = -Math.cos(formation);
    for (let k = tight ? 1 : 0; k < PULLS.length; k++) {
      const pull = PULLS[k];
      const dx = (-fz * right + fx * ahead) * pull;
      const dz = (fx * right + fz * ahead) * pull;
      spot.x = player.x + dx;
      spot.z = player.z + dz;
      if (!query.isBlocked(spot.x, spot.z, RADIUS) && !query.barred(player.x, player.z, spot.x, spot.z)) return spot;
    }
    spot.x = player.x;
    spot.z = player.z;
    return spot;
  }

  function place(i: number, player: Actor) {
    const mate = mates[i];
    const at = slot(i, player);
    mate.x = mate.lastX = at.x;
    mate.z = mate.lastZ = at.z;
    mate.yaw = player.yaw;
    mate.node = -1;
    mate.covered = mate.moving = false;
    mate.covering = mate.since = mate.flanking = 0;
    mate.leg = mate.way.length;
  }

  /** Fills place `i` with `id`, fresh, beside the player. */
  function join(i: number, id: OperatorId, player: Actor) {
    Object.assign(mates[i], blank(id));
    mates[i].active = true;
    // Each looks about at its own moment.
    mates[i].probe = i * 0.3;
    place(i, player);
  }

  /** Whether nothing solid lies between (x, y, z) and the Bot's chest. */
  function sees(x: number, y: number, z: number, bot: Bot) {
    const dx = bot.x - x;
    const dz = bot.z - z;
    return !query.raycast(x, y, z, dx, 1.2 - y, dz, Math.hypot(dx, 1.2 - y, dz)) && !screened(x, z, bot.x, bot.z);
  }

  /** The nearest Bot in sight, those shooting and the one already fought first. */
  function pick(mate: Mate) {
    let best = -1;
    let score = Infinity;
    // Falling back, it looks no further than it can while keeping low.
    const eye = mate.retreating && !mate.moving ? CROUCH_EYE : 1.55;
    for (let k = 0; k < bots.length; k++) {
      const bot = bots[k];
      if (!bot.alive) continue;
      const away = Math.hypot(bot.x - mate.x, bot.z - mate.z);
      const rank = away - (bot.visible ? 10 : 0) - (k === mate.target ? 4 : 0);
      if (away > ENGAGE || rank >= score || !sees(mate.x, eye, mate.z, bot)) continue;
      best = k;
      score = rank;
    }
    return best;
  }

  /** Something waist-high between (x, z) and `bot`, within 2.5 m. */
  function waist(x: number, z: number, bot: Bot) {
    const dx = bot.x - x;
    const dz = bot.z - z;
    return !!query.raycast(x, 0.8, z, dx, 0, dz, Math.min(2.5, Math.hypot(dx, dz)));
  }

  /** Low cover at (x, z): a crouched body is hidden from the Bot, a standing one can still shoot it. */
  function low(x: number, z: number, bot: Bot) {
    return waist(x, z, bot) && sees(x, 1.55, z, bot);
  }

  function takeCover(mate: Mate, i: number, player: Actor, bot: Bot) {
    mate.covering = 1.5;
    mate.covered = low(mate.x, mate.z, bot);
    mate.coverX = mate.x;
    mate.coverZ = mate.z;
    // At an angle it chose, it stays put.
    if (mate.covered || mate.flanking > 0) return;
    const at = slot(i, player);
    for (let k = 0; k < 8; k++) {
      const x = mate.x + Math.cos((k / 4) * Math.PI) * 2;
      const z = mate.z + Math.sin((k / 4) * Math.PI) * 2;
      if (Math.hypot(x - at.x, z - at.z) > 4 || query.isBlocked(x, z, RADIUS) || !low(x, z, bot)) continue;
      mate.coverX = x;
      mate.coverZ = z;
      mate.covered = true;
      mate.covering = 4;
      return;
    }
  }

  /** The living Bots within reach of the player, those alert or seeing first, into `foes`; how many. */
  function threats(player: Actor) {
    let count = 0;
    for (let k = 0; k < bots.length; k++) {
      const bot = bots[k];
      if (!bot.alive) continue;
      const away = Math.hypot(bot.x - player.x, bot.z - player.z);
      if (away > THREAT) continue;
      const rank = away - (bot.visible ? 10 : 0) - (bot.mode === 'alert' ? 5 : 0);
      let at = count;
      while (at > 0 && rank < foeRanks[at - 1]) at--;
      if (at === foes.length) continue;
      if (count < foes.length) count++;
      for (let j = count - 1; j > at; j--) {
        foes[j] = foes[j - 1];
        foeRanks[j] = foeRanks[j - 1];
      }
      foes[at] = k;
      foeRanks[at] = rank;
    }
    return count;
  }

  /** Whether (x, z) lies in the strip kept clear for the camera and the aim, out to `reach` ahead. */
  function inStrip(player: Actor, x: number, z: number, reach = CLEAR.ahead) {
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const ahead = (x - player.x) * fx + (z - player.z) * fz;
    const side = (z - player.z) * fx - (x - player.x) * fz;
    return Math.abs(side) < CLEAR.side && ahead > -CLEAR.behind && ahead < reach;
  }

  /** Whether walking straight from (ax, az) to (bx, bz) crosses that strip. */
  function cutsStrip(player: Actor, ax: number, az: number, bx: number, bz: number) {
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const from = (az - player.z) * fx - (ax - player.x) * fz;
    const to = (bz - player.z) * fx - (bx - player.x) * fz;
    if (from * to >= 0) return false;
    const t = from / (from - to);
    const ahead = (ax + (bx - ax) * t - player.x) * fx + (az + (bz - az) * t - player.z) * fz;
    return ahead > -CLEAR.behind && ahead < CLEAR.ahead;
  }

  /** Whether an active Shield Wall stands across the way from (ax, az) to (bx, bz), or right at its end. */
  function walled(ax: number, az: number, bx: number, bz: number) {
    for (let k = 0; k < walls.length; k++) {
      const w = walls[k];
      if (!w.active) continue;
      if (segmentsCross(ax, az, bx, bz, w.ax, w.az, w.bx, w.bz)) return true;
      if (distanceToSegment(bx, bz, w.ax, w.az, w.bx, w.bz) < RADIUS + 0.2) return true;
    }
    return false;
  }

  /** Whether `mate` can walk straight to an angle at (x, z), clear of walls, the aim and the others. */
  function open(mate: Mate, i: number, player: Actor, x: number, z: number) {
    if (query.isBlocked(x, z, RADIUS) || query.barred(mate.x, mate.z, x, z)) return false;
    if (inStrip(player, x, z, TETHER.spot) || cutsStrip(player, mate.x, mate.z, x, z)) return false;
    if (walled(mate.x, mate.z, x, z)) return false;
    for (let k = 0; k < MAX_SQUAD; k++) {
      const other = mates[k];
      if (k === i || !standing(other)) continue;
      if (Math.hypot(x - other.x, z - other.z) < APART) return false;
      if (other.flanking > 0 && Math.hypot(x - other.flankX, z - other.flankZ) < APART) return false;
    }
    return true;
  }

  /** Cover at (x, z): low cover, or the edge of a wall to step back behind towards the player. */
  function sheltered(x: number, z: number, player: Actor, bot: Bot) {
    if (waist(x, z, bot)) return true;
    const back = Math.hypot(player.x - x, player.z - z) || 1;
    return !sees(x + (player.x - x) / back, 1.55, z + (player.z - z) / back, bot);
  }

  /** Looks round the player for a spot with a line on a threat, the nearest and best covered. */
  function seekAngle(mate: Mate, i: number, player: Actor) {
    const count = threats(player);
    if (!count) return;
    const first = bots[foes[0]];
    const far = Math.hypot(first.x - player.x, first.z - player.z) || 1;
    const ux = (first.x - player.x) / far;
    const uz = (first.z - player.z) / far;
    let best = Infinity;
    for (let k = 0; k < FLANKS.length * 2; k++) {
      const { side, ahead } = FLANKS[k >> 1];
      const right = k & 1 ? -side : side;
      const x = player.x + ux * ahead - uz * right;
      const z = player.z + uz * ahead + ux * right;
      const walk = Math.hypot(x - mate.x, z - mate.z) + Math.max(0, ahead);
      if (walk - COVER_WORTH >= best || !open(mate, i, player, x, z)) continue;
      for (let t = 0; t < count; t++) {
        const bot = bots[foes[t]];
        if (Math.hypot(bot.x - x, bot.z - z) > ENGAGE || !sees(x, 1.55, z, bot)) continue;
        const value = walk - (sheltered(x, z, player, bot) ? COVER_WORTH : 0);
        if (value < best) {
          best = value;
          mate.flankX = x;
          mate.flankZ = z;
          mate.threat = foes[t];
          mate.flanking = HOLD + i * 0.5;
          mate.covered = false;
          mate.covering = 0;
        }
        break;
      }
    }
  }

  /** A crouching place close to its formation place, out of the nearest threat's sight, if there is one. */
  function hide(mate: Mate, i: number, player: Actor) {
    mate.covered = false;
    if (!threats(player)) return;
    const bot = bots[foes[0]];
    const at = slot(i, player, true);
    const { x: sx, z: sz } = at;
    for (let k = -1; k < 8; k++) {
      const x = k < 0 ? sx : sx + Math.cos((k / 4) * Math.PI) * 1.8;
      const z = k < 0 ? sz : sz + Math.sin((k / 4) * Math.PI) * 1.8;
      if (
        query.isBlocked(x, z, RADIUS) ||
        query.barred(player.x, player.z, x, z) ||
        walled(mate.x, mate.z, x, z) ||
        inStrip(player, x, z)
      )
        continue;
      if (inSight(bot, x, CROUCH_EYE, z)) continue;
      mate.coverX = x;
      mate.coverZ = z;
      mate.covered = true;
      mate.covering = PROBE + 0.5;
      return;
    }
  }

  /** Where it heads beyond its formation place: an angle on a threat, or, hurt, somewhere to hide. */
  function plan(mate: Mate, i: number, player: Actor, dt: number) {
    const hurt = mate.health < (mate.retreating ? RETREAT.until : RETREAT.at);
    if (hurt && !mate.retreating) mate.probe = mate.covering = 0;
    mate.retreating = hurt;
    const scripted = mate.leg < mate.way.length;
    if (mate.retreating || mate.limit || scripted) mate.flanking = 0;
    if (mate.flanking > 0) {
      // Held while it gives a target; the player moving off, or aiming past it, calls it back.
      mate.flanking = mate.target >= 0 ? Math.max(mate.flanking - dt, 1) : mate.flanking - dt;
      if (
        Math.hypot(mate.flankX - player.x, mate.flankZ - player.z) > TETHER.spot ||
        Math.hypot(mate.x - player.x, mate.z - player.z) > TETHER.self ||
        inStrip(player, mate.flankX, mate.flankZ) ||
        walled(mate.x, mate.z, mate.flankX, mate.flankZ)
      )
        mate.flanking = 0;
      return;
    }
    mate.probe -= dt;
    // One looks a step, so their rays never pile up; another due waits for the next.
    if (mate.probe > 0 || scripted || probed) return;
    mate.probe = PROBE;
    if (mate.retreating) hide(mate, i, player);
    else if (!mate.limit && mate.target < 0) seekAngle(mate, i, player);
    else return;
    probed = true;
  }

  function walk(mate: Mate, i: number, player: Actor, dt: number) {
    const fromPlayer = Math.hypot(mate.x - player.x, mate.z - player.z);
    if (fromPlayer > LEASH) return place(i, player);
    // A way it was given comes first, out of a cell say; then an angle it chose.
    const way = mate.leg < mate.way.length ? mate.way[mate.leg] : undefined;
    const flanking = mate.flanking > 0;
    const at = way ?? (flanking ? undefined : slot(i, player, mate.retreating));
    let gx = at ? at.x : mate.flankX;
    let gz = at ? at.z : mate.flankZ;
    mate.covering = Math.max(0, mate.covering - dt);
    if (!way && !flanking && mate.covering && mate.covered && Math.hypot(mate.coverX - gx, mate.coverZ - gz) < 5) {
      gx = mate.coverX;
      gz = mate.coverZ;
    } else if (!flanking) mate.covered = false;
    const away = Math.hypot(gx - mate.x, gz - mate.z);
    if (way && away < 0.4) return void mate.leg++;
    // An angle is taken right on its spot: short of it, the wall may still be in the way.
    const slack = flanking ? 0.1 : mate.moving ? 0.4 : mate.retreating ? 0.5 : mate.covered ? 0.3 : 1.6;
    mate.moving = !!way || away > slack;
    let mx = 0;
    let mz = 0;
    let speed = 0;
    if (mate.moving) {
      if (!way && query.barred(mate.x, mate.z, gx, gz)) {
        mate.flanking = 0;
        const step = trailing ? crumb(mate) : undefined;
        if (step) {
          mate.node = -1;
          gx = step.x;
          gz = step.z;
        } else {
          // Round a wall or fence by road, towards the player.
          if (mate.node < 0) mate.node = nav.nearest(mate.x, mate.z);
          else if (Math.hypot(roads.x[mate.node] - mate.x, roads.z[mate.node] - mate.z) < 0.9)
            mate.node = nav.closer(mate.node);
          gx = roads.x[mate.node];
          gz = roads.z[mate.node];
        }
      } else mate.node = -1;
      const length = Math.hypot(gx - mate.x, gz - mate.z) || 1;
      mx = (gx - mate.x) / length;
      mz = (gz - mate.z) / length;
      speed = way ? 3 : away > 8 ? 5.8 : away > 3.5 || flanking || mate.retreating ? 4.2 : 2.6;
    }
    // Out of the strip behind and ahead of the player, so no one stands between the camera and the aim.
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const ahead = (mate.x - player.x) * fx + (mate.z - player.z) * fz;
    const side = (mate.z - player.z) * fx - (mate.x - player.x) * fz;
    if (!way && Math.abs(side) < CLEAR.side && ahead > -CLEAR.behind && ahead < CLEAR.ahead) {
      const way = side < 0 || (!side && SLOTS[i][0] < 0) ? -1 : 1;
      mx -= fz * way;
      mz += fx * way;
      speed = Math.max(speed, 3.5);
    }
    mate.since += dt;
    const length = Math.hypot(mx, mz);
    if (length < 1e-3) {
      mate.since = 0;
      mate.lastX = mate.x;
      mate.lastZ = mate.z;
      return;
    }
    const fromX = mate.x;
    const fromZ = mate.z;
    const step = (speed * dt) / length;
    query.moveCircle(mate, mx * step, mz * step, RADIUS, mate);
    for (let k = 0; k < walls.length; k++) {
      const w = walls[k];
      if (w.active && distanceToSegment(mate.x, mate.z, w.ax, w.az, w.bx, w.bz) < RADIUS + 0.1) {
        mate.x = fromX;
        mate.z = fromZ;
      }
    }
    mate.stride += Math.hypot(mate.x - fromX, mate.z - fromZ);
    if (mate.target < 0) mate.yaw = Math.atan2(-mx, -mz);
    if (mate.since < 1.5) return;
    // Held up: give up the cover or road it was after, and a long way off or cut off, come back to the player.
    if (Math.hypot(mate.x - mate.lastX, mate.z - mate.lastZ) < 0.6) {
      mate.node = -1;
      mate.covered = false;
      if (flanking) {
        mate.flanking = 0;
        mate.probe = 3;
      } else if (way) mate.leg++;
      else if (fromPlayer > 14 || query.barred(mate.x, mate.z, player.x, player.z)) place(i, player);
    }
    mate.since = 0;
    mate.lastX = mate.x;
    mate.lastZ = mate.z;
  }

  function fire(mate: Mate, bot: Bot, dx: number, dz: number, away: number) {
    const struck = random() < SHOT.accuracy * Math.min(1, 0.5 + 5 / away);
    const gx = mate.x + (dx / away) * 0.6;
    const gz = mate.z + (dz / away) * 0.6;
    const wide = struck ? 0 : (random() - 0.5) * 2.4;
    const tx = bot.x - (dz / away) * wide;
    const tz = bot.z + (dx / away) * wide;
    events.add(EVENT.allyShot, WEAPON.m4, gx, 1.35, gz, tx, struck ? 1.2 : 1.7, tz);
    mate.flash = 0.06;
    heard(mate.x, mate.z);
    if (!struck) return;
    const head = random() < SHOT.head;
    hit(bot, SHOT.damage * (head ? 2 : 1), head);
  }

  function engage(mate: Mate, i: number, player: Actor, dt: number) {
    const ducking = player.eye < EYE_HEIGHT - 0.3;
    const bot = mate.target >= 0 ? bots[mate.target] : undefined;
    mate.cooldown = Math.max(0, mate.cooldown - dt);
    if (!bot?.alive) {
      mate.target = -1;
      mate.seen = mate.burst = 0;
      mate.crouched = !mate.moving && (ducking || mate.retreating);
      if (!mate.moving) {
        const threat = mate.flanking > 0 ? bots[mate.threat] : undefined;
        mate.yaw = threat ? Math.atan2(mate.x - threat.x, mate.z - threat.z) : player.yaw;
      }
      return;
    }
    const dx = bot.x - mate.x;
    const dz = bot.z - mate.z;
    const away = Math.hypot(dx, dz) || 1e-6;
    mate.yaw = Math.atan2(-dx, -dz);
    mate.seen += dt;
    // Falling back, it stays down and fires only on what it sees from there.
    const hunkered = mate.retreating && !mate.moving;
    if (!mate.burst && !mate.covering && !mate.moving && !mate.retreating) takeCover(mate, i, player, bot);
    mate.crouched = hunkered || (!mate.moving && !mate.burst && (mate.covered || ducking));
    if (mate.seen < SHOT.react || mate.cooldown) return;
    if (!sees(mate.x, hunkered ? CROUCH_EYE : EYE_HEIGHT - 0.1, mate.z, bot)) {
      mate.target = -1;
      return;
    }
    mate.crouched = hunkered;
    if (!mate.burst) mate.burst = SHOT.burst;
    mate.burst--;
    mate.cooldown = mate.burst ? SHOT.gap : SHOT.rest + random();
    fire(mate, bot, dx, dz, away);
  }

  function bleed(mate: Mate, i: number, held: boolean, dt: number) {
    if (held) {
      // The bleed-out waits while hands are on the wound.
      mate.revive += dt;
      if (mate.revive < REVIVE_SECONDS) return;
      mate.down = false;
      mate.health = REVIVE_HEALTH;
      mate.revive = mate.bleed = mate.calm = 0;
      tally.revives++;
      events.add(EVENT.revived, i, mate.x, 1, mate.z);
      return;
    }
    mate.revive = 0;
    mate.bleed = Math.max(0, mate.bleed - dt);
    if (mate.bleed) return;
    mate.lost = true;
    events.add(EVENT.bledOut, i, mate.x, 1, mate.z);
    bledOut?.(mate.id);
  }

  return {
    mates,
    /**
     * A new fight: `ids` join beside the player; `onBledOut` hears of each one that bleeds out. With
     * `follow`, a squadmate kept from the player by a wall walks in their steps.
     */
    start(
      difficulty: Difficulty,
      ids: readonly OperatorId[],
      player: Actor,
      onBledOut?: (id: OperatorId) => void,
      follow = false,
    ) {
      bleedFor = BLEED_SECONDS[difficulty];
      bledOut = onBledOut;
      formation = player.yaw;
      trailing = follow;
      head = crumbs = 0;
      for (let i = 0; i < MAX_SQUAD; i++) {
        if (i < ids.length) join(i, ids[i], player);
        else mates[i].active = false;
      }
    },
    clear() {
      bledOut = undefined;
      for (const mate of mates) mate.active = false;
    },
    /**
     * Adds `id` to the fight in progress; false when it is in already or there is no place. `own` puts it at
     * a spot of its own, with a way to walk first and its own bleed-out.
     */
    add(
      id: OperatorId,
      player: Actor,
      own?: { at: { x: number; z: number; yaw: number }; way: Mate['way']; bleed: number },
    ): boolean {
      if (mates.some((m) => m.active && m.id === id)) return false;
      const i = mates.findIndex((m) => !m.active);
      if (i < 0) return false;
      join(i, id, player);
      if (own) {
        const { x, z, yaw } = own.at;
        Object.assign(mates[i], { x, z, yaw, lastX: x, lastZ: z, way: own.way, leg: 0, limit: own.bleed });
      }
      events.add(EVENT.joined, i, mates[i].x, 1, mates[i].z);
      return true;
    },
    damage(i: number, amount: number) {
      const mate = mates[i];
      if (!standing(mate)) return;
      mate.health = Math.max(0, mate.health - amount);
      mate.calm = 0;
      if (mate.health > 0) return;
      mate.down = true;
      mate.bleed = mate.limit || bleedFor;
      mate.revive = mate.flanking = 0;
      mate.target = -1;
      mate.retreating = mate.crouched = mate.moving = false;
      events.add(EVENT.down, i, mate.x, 1, mate.z);
    },
    /** Those standing get `amount` back, as the player does when a wave is cleared. */
    heal(amount: number) {
      for (const mate of mates) if (standing(mate)) mate.health = Math.min(MATE_HEALTH, mate.health + amount);
    },
    /** Those who bled out come back beside the player, as a new wave starts. */
    rejoin(player: Actor) {
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        if (!mate.active || !mate.lost) continue;
        join(i, mate.id, player);
        events.add(EVENT.joined, i, mate.x, 1, mate.z);
      }
    },
    /**
     * The squadmate a Bot fights instead of the player, or −1: one in its `sight`, clearly nearer than the
     * player it sees at `away` metres. Every third Bot goes for the Squad even when it is a little further, so
     * squadmates draw fire too.
     */
    prey(bot: Bot, away: number, sight: number) {
      const weight = bots.indexOf(bot) % 3 === 1 ? 0.7 : 1.25;
      let best = -1;
      let near = away;
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        if (!standing(mate)) continue;
        const d = Math.hypot(mate.x - bot.x, mate.z - bot.z);
        if (d > sight || d * weight >= near || !inSight(bot, mate.x, eyeOf(mate), mate.z)) continue;
        best = i;
        near = d * weight;
      }
      return best;
    },
    /**
     * One Sim Loop step, `held` while REVIVE is held. Returns the DOWN squadmate within reach to revive, or
     * −1.
     */
    step(player: Actor, held: boolean, dt: number): number {
      // The formation turns after the player only past a little slack, so a glance moves no one.
      const turn = Math.atan2(Math.sin(player.yaw - formation), Math.cos(player.yaw - formation));
      if (Math.abs(turn) > 0.7) formation += Math.sign(turn) * Math.min(Math.abs(turn) - 0.7, 2 * dt);
      if (trailing) drop(player);
      probed = false;
      let revivable = -1;
      let near = REVIVE_REACH;
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        if (!mate.active || !mate.down || mate.lost) continue;
        const away = Math.hypot(mate.x - player.x, mate.z - player.z);
        if (away > near) continue;
        revivable = i;
        near = away;
      }
      for (let i = 0; i < MAX_SQUAD; i++) {
        const mate = mates[i];
        if (!mate.active || mate.lost) continue;
        if (mate.down) {
          bleed(mate, i, held && i === revivable, dt);
          continue;
        }
        mate.calm += dt;
        mate.flash = Math.max(0, mate.flash - dt);
        if (mate.calm > REGEN.after) mate.health = Math.min(MATE_HEALTH, mate.health + REGEN.rate * dt);
        mate.look -= dt;
        if (mate.look <= 0) {
          mate.look = 0.25;
          mate.target = pick(mate);
          // An angle with nothing left in range or sight from it is given up.
          if (mate.flanking > 0 && mate.target < 0) {
            const threat = bots[mate.threat];
            if (
              !threat?.alive ||
              Math.hypot(threat.x - mate.flankX, threat.z - mate.flankZ) > ENGAGE ||
              !sees(mate.flankX, 1.55, mate.flankZ, threat)
            )
              mate.flanking = 0;
          }
        }
        plan(mate, i, player, dt);
        walk(mate, i, player, dt);
        engage(mate, i, player, dt);
      }
      return revivable >= 0 && mates[revivable].down ? revivable : -1;
    },
  };
}