/**
 * The plants and street things that HD 3D draws as real 3D models. The city marks their vertices, so the
 * HD 3D shader hides them within reach of the camera while their models stand in the same places.
 */
import { PROP } from '../world/format';

/** Metres within which trees, and other things, show their 3D models. */
export const TREE_REACH = 120;
export const THING_REACH = 100;

/** The 3D model each swapped prop kind shows. */
export const SWAP_MODELS: Partial<Record<number, string>> = {
  [PROP.tree]: 'tree',
  [PROP.banana]: 'banana',
  [PROP.bamboo]: 'bamboo',
  [PROP.palm]: 'palm',
  [PROP.shade]: 'shade',
  [PROP.bike]: 'motorcycle',
  [PROP.tuktuk]: 'car',
  [PROP.truck]: 'truck',
  [PROP.stall]: 'stall',
  [PROP.goods]: 'goods',
};

/** Whether a swapped kind is a tree or other plant. */
export const isPlant = (kind: number) =>
  kind === PROP.tree || kind === PROP.banana || kind === PROP.bamboo || kind === PROP.palm || kind === PROP.shade;

export const swapReach = (kind: number) => (isPlant(kind) ? TREE_REACH : THING_REACH);

/** One swapped prop, placed as the city places its template. */
export interface Swapped {
  kind: number;
  x: number;
  z: number;
  scale: number;
  /** Radians from +x towards +z. */
  turn: number;
  /** Multiplies red and green, as plants are tinted. */
  red: number;
  green: number;
  variant: number;
}
