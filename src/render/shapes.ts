/**
 * Low-poly shapes merged into one geometry: boxes, tapered round limbs and ellipsoids, each vertex with a
 * normal, a colour, the joint it turns with and whether a tint recolours it. Built once at start.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three';

export type Vec = readonly [number, number, number];

/** Which joint moves a vertex: none, the knee, or the left or right shoulder. */
export const JOINT = { still: 0, knee: 1, leftArm: 2, rightArm: 3 } as const;

export interface Look {
  joint?: number;
  /** Cloth that a tint recolours, so each kind of Bot reads apart while skin stays skin. */
  cloth?: boolean;
}

export function createShapes() {
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const joints: number[] = [];
  const cloths: number[] = [];
  const indices: number[] = [];
  const colour = new Color();

  function vertex(p: Vec, n: Vec, hex: number, { joint = 0, cloth = false }: Look): number {
    colour.setHex(hex);
    positions.push(p[0], p[1], p[2]);
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    normals.push(n[0] / length, n[1] / length, n[2] / length);
    colours.push(colour.r, colour.g, colour.b);
    joints.push(joint);
    cloths.push(cloth ? 1 : 0);
    return joints.length - 1;
  }

  /** Joins two rings of the same length, wound to face out. */
  function stitch(low: number[], high: number[]) {
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length;
      indices.push(low[i], low[j], high[j], low[i], high[j], high[i]);
    }
  }

  /** A box of full sizes (w, h, d) centred on `at`, turned by `yaw` about the upright axis. */
  function box([w, h, d]: Vec, at: Vec, hex: number, look: Look = {}, yaw = 0) {
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const turn = ([x, y, z]: Vec): Vec => [x * cos + z * sin, y, -x * sin + z * cos];
    const faces: [Vec, Vec, Vec][] = [
      [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
      [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
      [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    ];
    for (const [n, u, v] of faces) {
      const corner = (s: number, t: number) => {
        const local: Vec = [
          ((n[0] + u[0] * s + v[0] * t) * w) / 2,
          ((n[1] + u[1] * s + v[1] * t) * h) / 2,
          ((n[2] + u[2] * s + v[2] * t) * d) / 2,
        ];
        const [x, y, z] = turn(local);
        return vertex([at[0] + x, at[1] + y, at[2] + z], turn(n), hex, look);
      };
      const [a, b, c, e] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      indices.push(a, b, c, a, c, e);
    }
  }

  /**
   * A tapered round limb from `from` to `to`, radius r0 to r1, its ends rounded off. `flat` squeezes the
   * cross-section front to back, as a chest is.
   */
  function tube(from: Vec, to: Vec, r0: number, r1: number, hex: number, look: Look = {}, sides = 8, flat = 1) {
    const axis: Vec = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(...axis) || 1;
    const a: Vec = [axis[0] / length, axis[1] / length, axis[2] / length];
    // Two directions across the axis; the first stays level so `flat` squeezes front to back.
    const side: Vec = Math.abs(a[1]) > 0.99 ? [1, 0, 0] : [a[2], 0, -a[0]];
    const sl = Math.hypot(...side);
    const u: Vec = [side[0] / sl, side[1] / sl, side[2] / sl];
    const v: Vec = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
    const ring = (centre: Vec, radius: number, lift: number, along: number) =>
      Array.from({ length: sides }, (_, i) => {
        const angle = (i / sides) * Math.PI * 2;
        const [c, s] = [Math.cos(angle), Math.sin(angle) * flat];
        const n: Vec = [
          u[0] * c + (v[0] * s) / (flat * flat) + a[0] * lift,
          u[1] * c + (v[1] * s) / (flat * flat) + a[1] * lift,
          u[2] * c + (v[2] * s) / (flat * flat) + a[2] * lift,
        ];
        return vertex(
          [
            centre[0] + (u[0] * c + v[0] * s) * radius + a[0] * along,
            centre[1] + (u[1] * c + v[1] * s) * radius + a[1] * along,
            centre[2] + (u[2] * c + v[2] * s) * radius + a[2] * along,
          ],
          n,
          hex,
          look,
        );
      });
    const low = ring(from, r0, 0, 0);
    const high = ring(to, r1, 0, 0);
    stitch(low, high);
    // A low point closes each end.
    const cap = (centre: Vec, radius: number, rim: number[], dir: 1 | -1) => {
      const reach = dir * radius * 0.55;
      const at: Vec = [centre[0] + a[0] * reach, centre[1] + a[1] * reach, centre[2] + a[2] * reach];
      const tip = vertex(at, [a[0] * dir, a[1] * dir, a[2] * dir], hex, look);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        if (dir > 0) indices.push(rim[i], rim[j], tip);
        else indices.push(rim[j], rim[i], tip);
      }
    };
    cap(from, r0, low, -1);
    cap(to, r1, high, 1);
  }

  /** An ellipsoid of radii (rx, ry, rz). */
  function ball(at: Vec, [rx, ry, rz]: Vec, hex: number, look: Look = {}, sides = 8, rows = 4) {
    const point = (lat: number, lon: number) => {
      const n: Vec = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
      return vertex(
        [at[0] + n[0] * rx, at[1] + n[1] * ry, at[2] + n[2] * rz],
        [n[0] / rx, n[1] / ry, n[2] / rz],
        hex,
        look,
      );
    };
    const ring = (row: number) =>
      Array.from({ length: sides }, (_, i) => point((row / rows - 0.5) * Math.PI, (i / sides) * Math.PI * 2));
    const [bottom, top] = [point(-Math.PI / 2, 0), point(Math.PI / 2, 0)];
    let below = ring(1);
    for (let i = 0; i < sides; i++) indices.push(bottom, below[(i + 1) % sides], below[i]);
    for (let row = 2; row < rows; row++) {
      const above = ring(row);
      stitch(below, above);
      below = above;
    }
    for (let i = 0; i < sides; i++) indices.push(below[i], below[(i + 1) % sides], top);
  }

  return {
    box,
    tube,
    ball,
    geometry(): BufferGeometry {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3));
      geometry.setAttribute('joint', new BufferAttribute(new Float32Array(joints), 1));
      geometry.setAttribute('cloth', new BufferAttribute(new Float32Array(cloths), 1));
      geometry.setIndex(indices);
      return geometry;
    },
  };
}

export type Shapes = ReturnType<typeof createShapes>;
