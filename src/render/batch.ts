/** A small dynamic mesh refilled every frame: all its arrays are made once, so filling allocates nothing. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, type Color, type Material } from 'three';

/** Brightness of each side of a box, so unlit shapes still read: top, bottom, front, back, sides. */
export const FACE_LIGHT = [1, 0.5, 0.85, 0.62, 0.74, 0.74];

// Corners of a unit cube, four per face in the order of FACE_LIGHT, wound to face outwards.
// prettier-ignore
export const CUBE = [
  [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1],
  [1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
  [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1],
  [1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1],
];

export function createBatch(vertices: number, material: Material) {
  const positions = new Float32Array(vertices * 3);
  const colours = new Float32Array(vertices * 4);
  const index = new Uint16Array(vertices * 3);
  const position = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage);
  const colour = new BufferAttribute(colours, 4).setUsage(DynamicDrawUsage);
  const indices = new BufferAttribute(index, 1).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', colour);
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const ranges = [positions, colours, index].map(() => ({ start: 0, count: 0 }));
  let nv = 0;
  let ni = 0;

  function vertex(x: number, y: number, z: number, r: number, g: number, b: number, a: number): number {
    positions[nv * 3] = x;
    positions[nv * 3 + 1] = y;
    positions[nv * 3 + 2] = z;
    colours[nv * 4] = r;
    colours[nv * 4 + 1] = g;
    colours[nv * 4 + 2] = b;
    colours[nv * 4 + 3] = a;
    return nv++;
  }

  const room = (more: number) => nv + more <= vertices;

  return {
    mesh,
    vertex,
    room,
    /** Uses no `this`, so it can be passed on by itself. */
    triangle(a: number, b: number, c: number) {
      index[ni++] = a;
      index[ni++] = b;
      index[ni++] = c;
    },
    /** A box of half sizes (hx, hy, hz) turned by `yaw` about its centre. */
    box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, c: Color, a = 1) {
      if (!room(24)) return;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (let face = 0; face < 6; face++) {
        const light = FACE_LIGHT[face];
        const first = nv;
        for (let k = 0; k < 4; k++) {
          const [ux, uy, uz] = CUBE[face * 4 + k];
          const lx = ux * hx;
          const lz = uz * hz;
          vertex(
            x + lx * cos + lz * sin,
            y + uy * hy,
            z - lx * sin + lz * cos,
            c.r * light,
            c.g * light,
            c.b * light,
            a,
          );
        }
        this.triangle(first, first + 1, first + 2);
        this.triangle(first, first + 2, first + 3);
      }
    },
    begin() {
      nv = ni = 0;
    },
    /** Uploads only what was filled. */
    end() {
      const attributes = [position, colour, indices];
      const counts = [nv * 3, nv * 4, ni];
      for (let i = 0; i < 3; i++) {
        ranges[i].count = counts[i];
        attributes[i].updateRanges.length = 0;
        attributes[i].updateRanges.push(ranges[i]);
        attributes[i].needsUpdate = true;
      }
      geometry.setDrawRange(0, ni);
      mesh.visible = ni > 0;
    },
  };
}

export type Batch = ReturnType<typeof createBatch>;
