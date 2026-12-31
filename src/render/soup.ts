/**
 * What the story compounds' scenery is built of, as one mesh each: a triangle soup with a colour and an atlas
 * spot at each corner, the atlas with a compound's sign and the flag, and the waving flag on its pole.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';
import { CUBE, FACE_LIGHT } from './batch';

export const CREAM = 0xe5d6a0;
export const RED = 0x7a2c2c;
export const BRICK = 0x9c5440;
export const GREY = 0xa9adae;
export const DARK = 0x66646a;
export const STEEL = 0x3d4044;
export const DIRT = 0x9a8766;

/**
 * The atlas: the sign along the top, the flag and a small plate below it, and a white patch for everything
 * untextured.
 */
const ATLAS = { width: 1024, height: 256 };
export const SIGN = [0, 0, 1024, 128] as const;
const BANNER = [0, 128, 192, 128] as const;
export const PLATE = [208, 144, 560, 96] as const;
const WHITE = [1000, 232, 16, 16] as const;
export type Area = readonly [number, number, number, number];

/** The flag's cloth: metres, and the squares it waves in. */
const CLOTH = { width: 2.7, height: 1.8, columns: 12, rows: 6, top: 8 };

export type P = [number, number, number];

/** A growing triangle soup; `lit` shading is baked for the unlit Classic material. */
export function soup(lit: boolean) {
  const position: number[] = [];
  const colour: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const paint = new Color();
  const spot = (area: Area, s: number, t: number) => [
    (area[0] + s * area[2]) / ATLAS.width,
    1 - (area[1] + t * area[3]) / ATLAS.height,
  ];
  /** A four-cornered face, `corners` going round; `area` is mapped corner for corner. */
  function quad(corners: P[], hex: number, light = 1, area?: Area, twoSided = false) {
    const first = position.length / 3;
    paint.setHex(hex);
    const shade = lit ? light : 1;
    corners.forEach(([x, y, z], k) => {
      position.push(x, y, z);
      colour.push(paint.r * shade, paint.g * shade, paint.b * shade);
      // Corners go bottom left, bottom right, top right, top left.
      uv.push(...(area ? spot(area, k === 1 || k === 2 ? 1 : 0, k < 2 ? 1 : 0) : spot(WHITE, 0.5, 0.5)));
    });
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    if (twoSided) index.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }
  /** A still geometry of coloured triangles, such as the cover's. */
  function append(geometry: BufferGeometry) {
    const first = position.length / 3;
    const from = geometry.getAttribute('position');
    const tint = geometry.getAttribute('color');
    const [s, t] = spot(WHITE, 0.5, 0.5);
    for (let i = 0; i < from.count; i++) {
      position.push(from.getX(i), from.getY(i), from.getZ(i));
      colour.push(tint.getX(i), tint.getY(i), tint.getZ(i));
      uv.push(s, t);
    }
    const order = geometry.getIndex()!;
    for (let i = 0; i < order.count; i++) index.push(first + order.getX(i));
  }
  /** A box centred at (x, y, z), its half sizes (hx, hy, hz), turned `turn` from +x towards +z. */
  function box(x: number, y: number, z: number, hx: number, hy: number, hz: number, turn: number, hex: number) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    for (let face = 0; face < 6; face++) {
      const corners = [0, 1, 2, 3].map((k): P => {
        const [ux, uy, uz] = CUBE[face * 4 + k];
        const lx = ux * hx;
        const lz = uz * hz;
        return [x + lx * cos - lz * sin, y + uy * hy, z + lx * sin + lz * cos];
      });
      quad(corners, hex, FACE_LIGHT[face]);
    }
  }
  function geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }
  return { quad, append, box, geometry, count: () => position.length / 3 };
}

export type Soup = ReturnType<typeof soup>;

/**
 * The canvas atlas, with `text` on a sign of `ground` colour, under `above` when given, and `plate` on the small
 * plate. Burmese is drawn with the phone's own font, as the town's signs are.
 */
export function atlas(text: string, ground: string, above?: string, plate?: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.width;
  canvas.height = ATLAS.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = ground;
  ctx.fillRect(...SIGN);
  ctx.strokeStyle = '#e5d6a0';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, SIGN[2] - 16, SIGN[3] - 16);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const write = (line: string, y: number, size: number, hex: string) => {
    ctx.fillStyle = hex;
    ctx.font = `bold ${size}px "Noto Sans Myanmar", sans-serif`;
    ctx.fillText(line, SIGN[2] / 2, y, SIGN[2] - 48);
  };
  if (above) {
    write(above, 46, 54, '#f6efd8');
    write(text, 98, 40, '#e6c35c');
  } else {
    write(text, SIGN[3] / 2 + 4, 60, '#f6efd8');
  }
  if (plate) {
    const [px, py, pw, ph] = PLATE;
    ctx.fillStyle = ground;
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = '#f6efd8';
    ctx.font = 'bold 44px "Noto Sans Myanmar", sans-serif';
    ctx.fillText(plate, px + pw / 2, py + ph / 2 + 2, pw - 24);
  }
  // The flag of Myanmar: yellow, green and red bands with a white star.
  const [x, y, w, h] = BANNER;
  ['#fecb00', '#34b233', '#ea2839'].forEach((band, i) => {
    ctx.fillStyle = band;
    ctx.fillRect(x, y + (h * i) / 3, w, h / 3 + 1);
  });
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  const radius = h * 0.42;
  for (let k = 0; k < 10; k++) {
    const angle = (k * Math.PI) / 5 - Math.PI / 2;
    const reach = k % 2 ? radius * 0.382 : radius;
    ctx.lineTo(x + w / 2 + Math.cos(angle) * reach, y + h / 2 + radius * 0.08 + Math.sin(angle) * reach);
  }
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(...WHITE);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * A flagpole on a stepped plinth at (x, z), its flag flying along (fx, fz). Call once the still parts are in,
 * as the cloth moves; the function returned waves it at `wind` seconds in a position array.
 */
export function flag(fixed: Soup, x: number, z: number, turn: number) {
  const step = (size: number, y0: number, y1: number, hex: number) =>
    fixed.box(x, (y0 + y1) / 2, z, size / 2, (y1 - y0) / 2, size / 2, turn, hex);
  step(2.4, 0, 0.3, GREY);
  step(1.4, 0.3, 0.66, CREAM);
  step(0.14, 0.66, CLOTH.top + 0.1, GREY);
  step(0.24, CLOTH.top + 0.1, CLOTH.top + 0.32, CREAM);
}

/** The flag's cloth, flying from (x, z) along (fx, fz), laid at the end of `fixed` and then only moved. */
export function cloth(fixed: Soup, x: number, z: number, fx: number, fz: number) {
  const { columns, rows } = CLOTH;
  const start = fixed.count();
  const flat: P[] = [
    [x, 0, z],
    [x, 0, z],
    [x, 0, z],
    [x, 0, z],
  ];
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const area: Area = [
        BANNER[0] + (BANNER[2] * i) / columns,
        BANNER[1] + (BANNER[3] * j) / rows,
        BANNER[2] / columns,
        BANNER[3] / rows,
      ];
      fixed.quad(flat, 0xffffff, 1, area, true);
    }
  }
  return function wave(position: Float32Array, wind: number) {
    let n = start * 3;
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        // Bottom left, bottom right, top right, top left, as the soup lays a quad out.
        for (let k = 0; k < 4; k++) {
          const s = (i + (k === 1 || k === 2 ? 1 : 0)) / columns;
          const t = (j + (k < 2 ? 1 : 0)) / rows;
          const sway = Math.sin(s * 6 - wind * 4.2 + t) * 0.22 * s;
          position[n++] = x + fx * (0.07 + s * CLOTH.width) - fz * sway;
          position[n++] = CLOTH.top - t * CLOTH.height - s * s * 0.12;
          position[n++] = z + fz * (0.07 + s * CLOTH.width) + fx * sway;
        }
      }
    }
  };
}

/** Metres from the player beyond which a compound's flag stands still and it casts no shadow. */
export const FAR_COMPOUND = 260;

/**
 * The soup as one mesh, whose vertices from `moving` on are moved and uploaded again each frame without
 * making garbage. From `flat` on, they also wave or lie flat, so they are lit as facing up.
 */
export function sceneryMesh(fixed: Soup, map: CanvasTexture, hd: boolean, moving: number, flat = moving) {
  const material = hd
    ? new MeshStandardMaterial({ vertexColors: true, map, roughness: 0.85, metalness: 0 })
    : new MeshBasicMaterial({ vertexColors: true, map });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  const geometry = fixed.geometry();
  const position = geometry.getAttribute('position') as BufferAttribute;
  const colour = geometry.getAttribute('color') as BufferAttribute;
  const normal = geometry.getAttribute('normal') as BufferAttribute;
  position.setUsage(DynamicDrawUsage);
  colour.setUsage(DynamicDrawUsage);
  // These face up or so; lit evenly, they never need new normals.
  for (let i = flat; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
  const mesh = new Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = hd;
  mesh.receiveShadow = hd;
  /** Uploads the moving end of an attribute only; the ranges are made once. */
  const moved = { start: moving * 3, count: (position.count - moving) * 3 };
  const upload = (attribute: BufferAttribute) => {
    attribute.updateRanges.length = 0;
    attribute.updateRanges.push(moved);
    attribute.needsUpdate = true;
  };
  return { mesh, position, colour, upload };
}

/** A flat ring at ground height round (x, z), laid at the end of `fixed` and then only moved. */
export function ring(fixed: Soup, x: number, z: number, outer: number, steps = 48) {
  const start = fixed.count();
  const flat: P[] = [
    [x, 0, z],
    [x, 0, z],
    [x, 0, z],
    [x, 0, z],
  ];
  for (let k = 0; k < steps; k++) fixed.quad(flat, 0xffffff);
  const paint = new Color();
  /** Draws the ring in `hex`, or hides it with a negative `hex`. */
  return function draw(position: Float32Array, colours: Float32Array, hex: number) {
    let n = start * 3;
    const shown = hex >= 0;
    paint.setHex(shown ? hex : 0);
    for (let k = 0; k < steps; k++) {
      for (let c = 0; c < 4; c++) {
        // Round from the far end of the step first, so the face looks up.
        const angle = ((k + (c === 0 || c === 3 ? 1 : 0)) / steps) * Math.PI * 2;
        const radius = shown ? outer - (c < 2 ? 0 : 0.3) : 0;
        const vertex = n / 3;
        position[n++] = x + Math.cos(angle) * radius;
        position[n++] = 0.06;
        position[n++] = z + Math.sin(angle) * radius;
        colours[vertex * 3] = paint.r;
        colours[vertex * 3 + 1] = paint.g;
        colours[vertex * 3 + 2] = paint.b;
      }
    }
  };
}

/** A stand-in Watchtower of boxes, for want of the model. */
export function towerStandIn(
  fixed: Soup,
  tower: { x: number; z: number; turn: number },
  size: { length: number; width: number; height: number },
) {
  const box = (along: number, across: number, y0: number, y1: number, hex: number) =>
    fixed.box(tower.x, (y0 + y1) / 2, tower.z, along / 2, (y1 - y0) / 2, across / 2, tower.turn, hex);
  const [cos, sin] = [Math.cos(tower.turn), Math.sin(tower.turn)];
  for (const [i, j] of [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ]) {
    const [lx, lz] = [(i * size.length) / 2.4, (j * size.width) / 2.4];
    fixed.box(tower.x + lx * cos - lz * sin, 2.4, tower.z + lx * sin + lz * cos, 0.12, 2.4, 0.12, tower.turn, BRICK);
  }
  box(size.length, size.width, 4.8, 5, BRICK);
  box(size.length * 0.9, size.width * 0.9, 5, 5.9, CREAM);
  box(size.length, size.width, size.height - 0.35, size.height, RED);
}

/** A stand-in tree of two boxes. */
export function treeStandIn(fixed: Soup, tree: { kind: 'shade' | 'banana'; x: number; z: number }) {
  const tall = tree.kind === 'shade';
  const trunk = tall ? 3.6 : 2.2;
  fixed.box(tree.x, trunk / 2, tree.z, 0.22, trunk / 2, 0.22, 0, 0x6e553d);
  const [wide, deep, hex] = tall ? [2.6, 1.6, 0x4f7a3a] : [1.2, 0.8, 0x6a9a3f];
  fixed.box(tree.x, trunk + deep * 0.6, tree.z, wide, deep, wide, 0.4, hex);
}
