/** Which roof a building gets: gable or hip fitted to near-rectangular footprints, else flat. */
import type { Point } from '../../src/geo/projection.ts';
import { orientRing, signedAreaXZ } from '../../src/geo/rings.ts';
import type { Footprint, RoofShape } from './footprints.ts';

/** A footprint filling this much of its oriented box counts as a rectangle. */
const RECTANGULAR = 0.85;
/** Rectangles up to this area, or this narrow, get a pitched roof. */
const PITCHED_AREA = 150;
const PITCHED_WIDTH = 14;

type Quad = [Point, Point, Point, Point];

export interface RoofPlan {
  shape: RoofShape;
  /** Eave corners of a gable or hip roof in ring order; the first side is a long one. */
  corners: Quad | null;
  /** When the corners are the ring's own points, the ring index of the first one. */
  offset: number | null;
  rise: number;
}

const side = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The smallest rectangle around the ring, wound like an outer ring. */
export function orientedBox(ring: readonly Point[]): { corners: Quad; long: number; short: number } {
  let best = { area: Infinity, corners: [] as Point[], width: 0, depth: 0 };
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const length = side([ax, az], [bx, bz]);
    if (!length) continue;
    const ux = (bx - ax) / length;
    const uz = (bz - az) / length;
    let [minU, maxU, minV, maxV] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of ring) {
      const u = x * ux + z * uz;
      const v = z * ux - x * uz;
      [minU, maxU] = [Math.min(minU, u), Math.max(maxU, u)];
      [minV, maxV] = [Math.min(minV, v), Math.max(maxV, v)];
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area >= best.area - 1e-9) continue;
    const at = (u: number, v: number): Point => [u * ux - v * uz, u * uz + v * ux];
    const corners = [at(minU, minV), at(maxU, minV), at(maxU, maxV), at(minU, maxV)];
    best = { area, corners, width: maxU - minU, depth: maxV - minV };
  }
  return {
    corners: orientRing(best.corners) as Quad,
    long: Math.max(best.width, best.depth),
    short: Math.min(best.width, best.depth),
  };
}

export function roofPlan({ ring, id, roof }: Footprint): RoofPlan {
  const box = orientedBox(ring);
  const area = Math.abs(signedAreaXZ(ring));
  const rectangular = area >= RECTANGULAR * box.long * box.short;
  const pitched = rectangular && (area <= PITCHED_AREA || box.short <= PITCHED_WIDTH);
  let shape: RoofShape = roof ?? (pitched ? ((id >>> 21) % 4 === 0 ? 'hip' : 'gable') : 'flat');
  if ((shape === 'gable' || shape === 'hip') && !rectangular) shape = 'flat';
  if (shape === 'flat' || shape === 'stupa') return { shape, corners: null, offset: null, rise: 0 };

  const own = ring.length === 4;
  const corners = own ? (ring as Quad) : box.corners;
  const start =
    side(corners[0], corners[1]) + side(corners[2], corners[3]) >= side(corners[1], corners[2]) * 2;
  const from = start ? 0 : 1;
  const turned = [0, 1, 2, 3].map((i) => corners[(i + from) % 4]) as Quad;
  // 1.2–2.0 m by id; very wide halls rise higher, very narrow sheds stay low.
  const byId = 1.2 + (((id >>> 16) % 101) / 100) * 0.8;
  const rise = Math.min(Math.max(byId, Math.min(4, box.short * 0.1)), Math.max(0.5, box.short * 0.35));
  return { shape, corners: turned, offset: own ? from : null, rise };
}
