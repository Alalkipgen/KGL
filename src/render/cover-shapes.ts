/**
 * The cover as a few boxes each: what Classic draws, and what HD 3D draws for a kind whose model is not in
 * the HD Pack. Each fills the box it blocks with.
 */
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial } from 'three';
import { COVER, type Cover, type CoverKind } from '../sim/cover';
import { CUBE, FACE_LIGHT } from './batch';

/** Centre and half sizes as shares of the kind's length, height and width, then the colour. */
type Box = [number, number, number, number, number, number, number];

const HOUSE = (wall: number): Box[] => [
  [0, 0.36, 0, 0.46, 0.36, 0.46, wall],
  [0, 0.8, 0, 0.5, 0.08, 0.5, 0x8f9499],
  [0, 0.94, 0, 0.5, 0.06, 0.26, 0xa3a8ac],
];
const WHEELS: Box[] = [
  [0.3, 0.16, 0, 0.1, 0.16, 0.5, 0x222326],
  [-0.3, 0.16, 0, 0.1, 0.16, 0.5, 0x222326],
];

const SHAPES: Record<CoverKind, Box[]> = {
  stiltHouse: [
    [0.32, 0.14, 0.4, 0.04, 0.14, 0.04, 0x5c4330],
    [0.32, 0.14, -0.4, 0.04, 0.14, 0.04, 0x5c4330],
    [-0.4, 0.14, 0.4, 0.04, 0.14, 0.04, 0x5c4330],
    [-0.4, 0.14, -0.4, 0.04, 0.14, 0.04, 0x5c4330],
    [0, 0.48, 0, 0.46, 0.2, 0.46, 0x86603f],
    [0, 0.76, 0, 0.5, 0.08, 0.5, 0x8f9499],
    [0, 0.92, 0, 0.5, 0.08, 0.26, 0xa3a8ac],
  ],
  shophouse: HOUSE(0xbdb7a8),
  bunker: [
    [0.42, 0.33, 0, 0.08, 0.33, 0.5, 0xb59c6e],
    [-0.42, 0.33, 0, 0.08, 0.33, 0.5, 0xb59c6e],
    [0, 0.33, 0.42, 0.34, 0.33, 0.08, 0xa88f63],
    [0, 0.33, -0.42, 0.34, 0.33, 0.08, 0xa88f63],
  ],
  checkpoint: [
    [0, 0.2, 0, 0.5, 0.2, 0.5, 0xb59c6e],
    [0, 0.68, 0, 0.5, 0.08, 0.1, 0xe4b320],
    [0.4, 0.5, 0, 0.05, 0.5, 0.12, 0x7a5636],
    [-0.4, 0.5, 0, 0.05, 0.5, 0.12, 0x7a5636],
  ],
  pickup: [
    ...WHEELS,
    [0, 0.4, 0, 0.5, 0.18, 0.47, 0xd9d8d2],
    [0.05, 0.78, 0, 0.2, 0.22, 0.45, 0xc6c6c1],
  ],
  htawlargyi: [
    ...WHEELS,
    [-0.14, 0.55, 0, 0.36, 0.22, 0.48, 0x7a5636],
    [0.34, 0.45, 0, 0.16, 0.2, 0.25, 0x3d4044],
  ],
  motorbike: [
    [0.36, 0.24, 0, 0.14, 0.24, 0.08, 0x222326],
    [-0.36, 0.24, 0, 0.14, 0.24, 0.08, 0x222326],
    [0, 0.5, 0, 0.36, 0.14, 0.14, 0x8e2b24],
    [0.28, 0.82, 0, 0.03, 0.18, 0.5, 0x3d4044],
  ],
  barrier: [
    [0, 0.18, 0, 0.5, 0.18, 0.5, 0x9b9a94],
    [0, 0.68, 0, 0.5, 0.32, 0.22, 0xe4b320],
  ],
  drum: [
    [0, 0.5, 0, 0.5, 0.5, 0.36, 0x7d4128],
    [0, 0.5, 0, 0.36, 0.49, 0.5, 0x6d3823],
  ],
};

/** Appends the boxes of one piece of cover, its front turned `turn` from +x, to the arrays. */
function add(kind: CoverKind, x: number, z: number, turn: number, out: Arrays) {
  const { length, width, height } = COVER[kind];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const colour = new Color();
  for (const [cx, cy, cz, hx, hy, hz, hex] of SHAPES[kind]) {
    colour.setHex(hex);
    for (let face = 0; face < 6; face++) {
      const first = out.position.length / 3;
      const light = FACE_LIGHT[face];
      for (let k = 0; k < 4; k++) {
        const [ux, uy, uz] = CUBE[face * 4 + k];
        const u = (cx + ux * hx) * length;
        const v = (cz + uz * hz) * width;
        out.position.push(x + u * cos - v * sin, (cy + uy * hy) * height, z + u * sin + v * cos);
        // Alpha is how much HD 3D's paint shines.
        out.colour.push(colour.r * light, colour.g * light, colour.b * light, 0.1);
      }
      out.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
}

interface Arrays {
  position: number[];
  colour: number[];
  index: number[];
}

function build(pieces: (out: Arrays) => void): BufferGeometry {
  const out: Arrays = { position: [], colour: [], index: [] };
  pieces(out);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(out.position), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(out.colour), 4));
  geometry.setIndex(out.index);
  geometry.computeVertexNormals();
  return geometry;
}

/** One kind at the origin, front towards +x. */
export const standIn = (kind: CoverKind) => build((out) => add(kind, 0, 0, 0, out));

/** All the cover as one still mesh, for Classic. */
export function coverMesh(cover: readonly Cover[]): Mesh {
  const geometry = build((out) => {
    for (const { kind, x, z, turn } of cover) add(kind, x, z, turn, out);
  });
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
  mesh.matrixAutoUpdate = false;
  return mesh;
}