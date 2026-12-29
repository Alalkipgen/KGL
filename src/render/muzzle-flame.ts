/** The shape of a muzzle flash: a hot yellow core, an orange jet ahead of the barrel and petals around it. */
import { Color } from 'three';

export const MUZZLE_CORE = new Color(0xffd45a);
export const MUZZLE_FLAME = new Color(0xff8a18);
export const MUZZLE_TIP = new Color(0xff4a00);
/** The most vertices one flame takes. */
export const FLAME_VERTICES = 26;

export interface Flame {
  x: number;
  y: number;
  z: number;
  /** The barrel's direction, a unit vector. */
  dx: number;
  dy: number;
  dz: number;
  /** Metres: the jet reaches 2.4 of these ahead. */
  size: number;
  /** Turns the petals about the barrel, so shots differ. */
  roll: number;
}

const PETALS = 5;

/** Adds one flame's triangles. `vertex` takes a straight (not premultiplied) colour and returns its index. */
export function muzzleFlame(
  vertex: (x: number, y: number, z: number, colour: Color, alpha: number) => number,
  triangle: (a: number, b: number, c: number) => void,
  { x, y, z, dx, dy, dz, size, roll }: Flame,
) {
  // Two directions across the barrel: u flat, v up from it.
  const flat = Math.hypot(dx, dz);
  const ux = flat > 1e-3 ? -dz / flat : 1;
  const uz = flat > 1e-3 ? dx / flat : 0;
  const vx = -uz * dy;
  const vy = uz * dx - ux * dz;
  const vz = ux * dy;
  /** A point `ahead` along the barrel and `out` from it at angle `a`, in sizes. */
  const at = (ahead: number, out: number, a: number, colour: Color, alpha: number) => {
    const c = Math.cos(a) * out * size;
    const s = Math.sin(a) * out * size;
    const d = ahead * size;
    return vertex(
      x + dx * d + ux * c + vx * s,
      y + dy * d + vy * s,
      z + dz * d + uz * c + vz * s,
      colour,
      alpha,
    );
  };
  for (let k = 0; k < PETALS; k++) {
    const a = roll + (k / PETALS) * Math.PI * 2;
    const reach = k % 2 ? 0.9 : 1.3;
    triangle(
      at(0, 0.3, a - 0.9, MUZZLE_FLAME, 0.9),
      at(0.6, reach, a, MUZZLE_TIP, 0.15),
      at(0, 0.3, a + 0.9, MUZZLE_FLAME, 0.9),
    );
  }
  const tip = at(2.4, 0, 0, MUZZLE_TIP, 0.15);
  const ring = [0, 1, 2, 3].map((k) => at(0, 0.4, roll + (k * Math.PI) / 2, MUZZLE_FLAME, 0.95));
  for (let k = 0; k < 4; k++) triangle(ring[k], tip, ring[(k + 1) % 4]);
  // The core: a small eight-sided gem over the rest.
  const front = at(0.55, 0, 0, MUZZLE_CORE, 1);
  const back = at(-0.2, 0, 0, MUZZLE_CORE, 1);
  const side = [0, 1, 2, 3].map((k) => at(0.1, 0.28, roll + (k * Math.PI) / 2, MUZZLE_CORE, 1));
  for (let k = 0; k < 4; k++) {
    triangle(side[k], front, side[(k + 1) % 4]);
    triangle(side[(k + 1) % 4], back, side[k]);
  }
}
