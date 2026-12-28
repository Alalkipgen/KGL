/**
 * Flat details that make a Landmark recognisable (DESIGN.md › Visual style), pushed a few centimetres
 * out of the wall. They are looks only: the World Pack keeps the plain footprint.
 */
import type { Point } from '../../src/geo/projection.ts';
import { wallNormal } from '../../src/geo/rings.ts';
import { MAX_BAYS, SURFACE, surfaceCode } from '../../src/world/format.ts';
import type { Footprint, WallStyle } from './footprints.ts';
import { ambientShade, BAY, wallShade, type Mesh } from './mesh.ts';
import { DETAILS, linear, type Rgb } from './palette.ts';

const PLAIN = surfaceCode(SURFACE.plain);

interface Wall {
  out: Mesh;
  a: Point;
  along: Point;
  normal: Point;
  length: number;
  shade: number;
}

/** The point `s` metres along the wall and `depth` metres out of it. */
const at = ({ a, along, normal }: Wall, s: number, depth: number): Point => [
  a[0] + along[0] * s + normal[0] * depth,
  a[1] + along[1] * s + normal[1] * depth,
];

/** A rectangle facing out of the wall, from s0 to s1 along it and from y0 to y1 up; codes at s0 and s1. */
function panel(
  wall: Wall,
  s0: number,
  s1: number,
  y0: number,
  y1: number,
  colour: Rgb,
  depth: number,
  [c0, c1]: readonly [number, number] = [PLAIN, PLAIN],
) {
  const { out, shade } = wall;
  const p = at(wall, s0, depth);
  const q = at(wall, s1, depth);
  const corners = [
    out.vertex(p, y0, colour, shade * ambientShade(y0), c0),
    out.vertex(q, y0, colour, shade * ambientShade(y0), c1),
    out.vertex(q, y1, colour, shade * ambientShade(y1), c1),
    out.vertex(p, y1, colour, shade * ambientShade(y1), c0),
  ];
  out.triangle(corners[0], corners[1], corners[2]);
  out.triangle(corners[0], corners[2], corners[3]);
}

/** A sloped sheet out from the wall, seen from above and below; codes at s0 and s1. */
function awning(
  wall: Wall,
  s0: number,
  s1: number,
  colour: Rgb,
  [high, low, depth]: readonly [number, number, number] = [2.9, 2.25, 1.2],
  [c0, c1]: readonly [number, number] = [PLAIN, PLAIN],
) {
  const { out, shade } = wall;
  const corners = [
    out.vertex(at(wall, s0, 0.03), high, colour, shade, c0),
    out.vertex(at(wall, s0, depth), low, colour, shade, c0),
    out.vertex(at(wall, s1, depth), low, colour, shade, c1),
    out.vertex(at(wall, s1, 0.03), high, colour, shade, c1),
  ];
  const [a, b, c, d] = corners;
  for (const [i, j, k] of [
    [a, b, c],
    [a, c, d],
  ]) {
    out.triangle(i, j, k);
    out.triangle(i, k, j);
  }
}

/** Evenly spaced bays of about `spacing` metres along the wall. */
function bays(wall: Wall, spacing: number): { count: number; width: number } {
  const count = Math.max(1, Math.round(wall.length / spacing));
  return { count, width: wall.length / count };
}

/** Red-brown posts between bays; about half the bays are open stalls with a counter and an awning. */
function market(wall: Wall, height: number, id: number) {
  const { count, width } = bays(wall, 3);
  const post = linear(DETAILS.post);
  for (let i = 0; i <= count; i++) {
    const s = Math.min(Math.max(i * width, 0.1), wall.length - 0.1);
    panel(wall, s - 0.1, s + 0.1, -0.3, height, post, 0.05);
  }
  for (let i = 0; i < count; i++) {
    if (((id >>> (i % 24)) & 1) === 0 || width < 1.5) continue;
    panel(wall, i * width + 0.35, (i + 1) * width - 0.35, 0, 2.2, linear(DETAILS.stall), 0.025);
    panel(wall, i * width + 0.3, (i + 1) * width - 0.3, 0.75, 0.95, linear(DETAILS.counter), 0.06);
    const colour = DETAILS.awnings[(id + i) % DETAILS.awnings.length];
    awning(wall, i * width + 0.15, (i + 1) * width - 0.15, linear(colour));
  }
}

/** Maroon trim under the eaves and along the base, and windows with white grilles. */
function hospital(wall: Wall, height: number) {
  const trim = linear(DETAILS.trim);
  const white = linear(DETAILS.grille);
  panel(wall, 0, wall.length, height - 0.3, height, trim, 0.03);
  panel(wall, 0, wall.length, -0.3, 0.45, trim, 0.03);
  const { count, width } = bays(wall, 3);
  for (let i = 0; i < count && width >= 1.8; i++) {
    const s = (i + 0.5) * width;
    panel(wall, s - 0.65, s + 0.65, 0.95, 2.25, white, 0.03);
    panel(wall, s - 0.55, s + 0.55, 1.05, 2.15, linear(DETAILS.glass), 0.045);
    for (const bar of [-0.2, 0.2]) panel(wall, s + bar - 0.025, s + bar + 0.025, 1.05, 2.15, white, 0.06);
  }
}

const STYLES: Record<WallStyle, (wall: Wall, height: number, id: number) => void> = { market, hospital };

function wallsOf(ring: readonly Point[], out: Mesh): Wall[] {
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const normal = wallNormal(b[0] - a[0], b[1] - a[1]);
    const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    return { out, a, along, normal, length, shade: wallShade(...normal) };
  });
}

/** Details on every wall long enough to carry them. */
export function decorate(out: Mesh, { ring, height, id, style }: Footprint) {
  if (!style) return;
  for (const wall of wallsOf(ring, out)) if (wall.length >= 2) STYLES[style](wall, height, id);
}

/** Metres in front of a wall where the street it faces is looked for. */
const PORCH = 4;
/** Walls shorter than this have no room for a door. */
const DOOR_WALL = 2.4;
/** A front this close to a road may be a shop with a corrugated awning; this share of them are. */
const SHOP_REACH = 8;
const SHOP_SHARE = 45;

/**
 * One door, over the middle window bay of the wall that faces the nearest road (else the longest wall), and
 * on some street fronts a corrugated awning. `distanceToRoad` gives Infinity where no road is near.
 */
export function door(out: Mesh, footprint: Footprint, distanceToRoad: (point: Point) => number) {
  const { ring, id, height, style } = footprint;
  if (style) return;
  let best: Wall | null = null;
  let score = Infinity;
  let street = Infinity;
  for (const wall of wallsOf(ring, out)) {
    if (wall.length < DOOR_WALL) continue;
    const gap = distanceToRoad(at(wall, wall.length / 2, PORCH));
    const value = Number.isFinite(gap) ? gap : 1000 - wall.length;
    if (value < score) [best, score, street] = [wall, value, gap];
  }
  if (!best) return;
  const { count, width } = bays(best, BAY);
  const middle = (Math.floor(count / 2) + 0.5) * width;
  const half = Math.min(1.1, Math.max(0.45, width / 4));
  const colour = linear(DETAILS.doors[(id >>> 5) % DETAILS.doors.length]);
  panel(best, middle - half, middle + half, -0.05, 2.25, colour, 0.04, [
    surfaceCode(SURFACE.door),
    surfaceCode(SURFACE.door, 1),
  ]);
  if (street > SHOP_REACH || (id >>> 13) % 100 >= SHOP_SHARE || height < 2.9) return;
  const sheet = linear(DETAILS.shopAwnings[(id >>> 17) % DETAILS.shopAwnings.length]);
  awning(
    best,
    0.1,
    best.length - 0.1,
    sheet,
    [2.7, 2.35, 1],
    [surfaceCode(SURFACE.metal), surfaceCode(SURFACE.metal, Math.min(MAX_BAYS, count))],
  );
}
