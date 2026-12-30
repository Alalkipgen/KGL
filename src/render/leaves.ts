/**
 * The leaf atlas the plants' cards are cut from, drawn in code so nothing has to be downloaded: clusters
 * of small leaves, big leaves, bamboo sprays, a palm frond and a banana leaf. RGB tints the card's
 * vertex colour (0.5 leaves it as it is) and alpha cuts out the shape. Below the leaves are painted signs.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat } from 'three';
import { ATLAS_HEIGHT, ATLAS_WIDTH, drawSigns } from './signs';

export const CELL = { broad: 0, large: 1, bamboo: 2, frond: 3, banana: 4 } as const;
export const COLUMNS = 4;
const SIZE = 128;
const WIDTH = ATLAS_WIDTH;
const HEIGHT = ATLAS_HEIGHT;
/** Cell rows in the atlas's height, so a cell's v is its row plus the share of it, over this. */
export const ROWS = HEIGHT / SIZE;
/** Texel rows at the top that hold leaf cells; signs fill the rest. */
const LEAF_HEIGHT = 2 * SIZE;
/** Alpha the shader cuts at; mips keep the share of texels above it. */
export const CUT = 0.5;

/** mulberry32: the same atlas on every phone. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Tint = [number, number, number];

/** Greens around neutral, a few yellow and dark ones. */
function tint(pick: () => number): Tint {
  const roll = pick();
  const light = 0.38 + 0.24 * pick();
  if (roll < 0.1) return [light * 1.45, light * 1.25, light * 0.6];
  if (roll < 0.35) return [light * 0.7, light * 0.75, light * 0.7];
  return [light, light * 1.05, light * 0.9];
}

/** Draws into one cell; coordinates are in cell pixels. */
function cell(data: Uint8Array, index: number) {
  const ox = (index % COLUMNS) * SIZE;
  const oy = Math.floor(index / COLUMNS) * SIZE;
  function put(x: number, y: number, [r, g, b]: Tint, alpha: number) {
    if (x < 1 || y < 1 || x >= SIZE - 1 || y >= SIZE - 1 || alpha <= 0) return;
    const at = ((oy + y) * WIDTH + ox + x) * 4;
    const over = Math.min(1, alpha);
    const under = data[at + 3] / 255;
    const out = over + under * (1 - over);
    for (let c = 0; c < 3; c++) {
      const value = [r, g, b][c] * 255;
      data[at + c] = Math.min(255, (value * over + data[at + c] * under * (1 - over)) / out);
    }
    data[at + 3] = out * 255;
  }
  /** A pointed leaf from (x, y) towards `angle`, with a paler midrib. */
  function leaf(x: number, y: number, angle: number, length: number, width: number, colour: Tint) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const reach = length + width;
    for (let py = Math.floor(y - reach); py <= y + reach; py++) {
      for (let px = Math.floor(x - reach); px <= x + reach; px++) {
        const u = ((px + 0.5 - x) * dx + (py + 0.5 - y) * dy) / length;
        if (u < 0 || u > 1) continue;
        const v = Math.abs(-(px + 0.5 - x) * dy + (py + 0.5 - y) * dx);
        const half = (width / 2) * Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.04)) ** 0.8;
        const edge = half - v + 0.5;
        const vein = v < 0.8 ? 1.25 : 1;
        const shade = (0.82 + 0.3 * u) * vein;
        put(px, py, [colour[0] * shade, colour[1] * shade, colour[2] * shade], edge);
      }
    }
  }
  return { leaf, put };
}

function draw(): Uint8Array {
  const data = new Uint8Array(WIDTH * HEIGHT * 4);
  // Empty texels carry a mid green, so filtering at the edges never darkens them.
  for (let i = 0; i < data.length; i += 4) data.set([110, 120, 90, 0], i);
  const pick = random(7);
  const cluster = (index: number, count: number, length: number, width: number, radius: number) => {
    const { leaf } = cell(data, index);
    for (let i = 0; i < count; i++) {
      const around = pick() * Math.PI * 2;
      const out = Math.sqrt(pick()) * radius;
      const angle = around + (pick() - 0.5) * 2.2;
      const size = length * (0.75 + 0.5 * pick());
      const x = 64 + Math.cos(around) * out - (Math.cos(angle) * size) / 2;
      const y = 64 + Math.sin(around) * out - (Math.sin(angle) * size) / 2;
      leaf(x, y, angle, size, width * (0.8 + 0.4 * pick()), tint(pick));
    }
  };
  cluster(CELL.broad, 120, 17, 9, 50);
  cluster(CELL.large, 60, 27, 15, 45);

  const bamboo = cell(data, CELL.bamboo);
  for (let i = 0; i < 46; i++) {
    const x = 30 + pick() * 68;
    const y = 14 + pick() * 62;
    const angle = Math.PI / 2 + (pick() - 0.5) * 2;
    bamboo.leaf(x, y, angle, 30 + pick() * 18, 6 + pick() * 2, tint(pick));
  }

  // The frond: its rib runs along the middle from u = 0 to 1, leaflets sweeping towards the tip.
  const frond = cell(data, CELL.frond);
  for (let x = 4; x < 118; x += 4) {
    const along = x / 124;
    const length = 46 * Math.sin(Math.PI * (0.15 + 0.8 * along)) + 8;
    for (const side of [-1, 1]) {
      const angle = side * (0.95 - 0.45 * along) + (pick() - 0.5) * 0.15;
      frond.leaf(x, 64, angle, length * (0.9 + 0.2 * pick()), 6, tint(pick));
    }
  }
  for (let x = 1; x < 124; x++) {
    for (let y = 62; y <= 65; y++) frond.put(x, y, [0.55, 0.56, 0.36], 1);
  }

  // The banana leaf: one broad blade with a pale midrib, side veins and a few tears.
  const banana = cell(data, CELL.banana);
  const tears = [28, 47, 66, 83, 97].map((x) => x + Math.floor(pick() * 6));
  for (let x = 1; x < 127; x++) {
    const along = x / 127;
    const half = 44 * Math.sin(Math.PI * Math.min(1, along * 0.9 + 0.08)) ** 0.6;
    for (let y = 1; y < 127; y++) {
      const v = y - 64;
      const edge = half - Math.abs(v) + 0.5;
      if (edge <= 0) continue;
      const slant = x - Math.abs(v) * 0.45;
      if (Math.abs(v) > 16 && tears.some((t) => Math.abs(slant - t) < 1.2 && Math.abs(v) > 16 + (t % 9)))
        continue;
      const vein = Math.abs((slant / 6) % 1) < 0.18 ? 1.12 : 1;
      const light = (0.46 + 0.08 * Math.sin(x * 0.11 + v * 0.07)) * vein * (v > 0 ? 0.92 : 1.06);
      banana.put(x, y, Math.abs(v) < 2 ? [0.66, 0.66, 0.44] : [light, light * 1.06, light * 0.86], edge);
    }
  }
  return data;
}

/** Share of leaf texels (the top rows) the shader would keep, after scaling alpha by `by`. */
function coverage(data: Uint8Array, by = 1): number {
  const end = Math.max(4, Math.floor((data.length * LEAF_HEIGHT) / HEIGHT / 4) * 4);
  let kept = 0;
  for (let i = 3; i < end; i += 4) if ((data[i] / 255) * by >= CUT) kept++;
  return kept / (end / 4);
}

/** Mipmaps whose alpha is scaled so distant crowns do not thin out and vanish. */
function mipmaps(base: Uint8Array) {
  const levels = [{ data: base, width: WIDTH, height: HEIGHT }];
  const wanted = coverage(base);
  let [data, width, height] = [base, WIDTH, HEIGHT];
  while (width > 1 || height > 1) {
    const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
    const half = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const rows = [Math.min(height - 1, y * 2), Math.min(height - 1, y * 2 + 1)];
        const columns = [Math.min(width - 1, x * 2), Math.min(width - 1, x * 2 + 1)];
        const sum = [0, 0, 0, 0];
        let weight = 0;
        for (const row of rows) {
          for (const column of columns) {
            const at = (row * width + column) * 4;
            const alpha = data[at + 3] + 1;
            for (let c = 0; c < 3; c++) sum[c] += data[at + c] * alpha;
            sum[3] += data[at + 3];
            weight += alpha;
          }
        }
        half.set([sum[0] / weight, sum[1] / weight, sum[2] / weight, sum[3] / 4], (y * w + x) * 4);
      }
    }
    [data, width, height] = [half, w, h];
    const scaled = half.slice();
    let [low, high] = [1, 8];
    for (let step = 0; step < 10; step++) {
      const middle = (low + high) / 2;
      if (coverage(half, middle) < wanted) low = middle;
      else high = middle;
    }
    for (let i = 3; i < scaled.length; i += 4) scaled[i] = Math.min(255, half[i] * low);
    levels.push({ data: scaled, width: w, height: h });
  }
  return levels;
}

export function createLeafAtlas(): DataTexture {
  const base = draw();
  drawSigns(base);
  const texture = new DataTexture(base, WIDTH, HEIGHT, RGBAFormat);
  texture.mipmaps = mipmaps(base);
  texture.generateMipmaps = false;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
