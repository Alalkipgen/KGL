/** Colours of the Render Pack and Ground Raster, authored in sRGB (DESIGN.md › Visual style). */
import { GROUND_COLOUR, type RoadClass } from '../../src/world/format.ts';

export const TIMBER = '#8a6a4a';
export const WALL_COLOURS = ['#e8dcc0', '#ecebe6', '#e9d99a', '#c5d6b4', TIMBER];
/** Corrugated metal and its share in percent: rust red dominates, then zinc grey. */
const ROOF_COLOURS: [string, number][] = [
  ['#9c5440', 40],
  ['#a9adae', 35],
  ['#7d93a8', 12],
  ['#7f9a82', 13],
];
export const STUPA_BASE = '#8e4a32';
export const STUPA_TERRACE = '#b5654a';

/** Landmark details, from photos the owner shared and news photos. */
export const DETAILS = {
  post: '#8e4a32',
  stall: '#4d3b30',
  counter: '#a7825a',
  awnings: ['#4f7f57', '#4f7f57', '#3f6a8c'],
  trim: '#7a2c2c',
  grille: '#f0efe9',
  glass: '#2f3b45',
  doors: ['#6d4a30', '#5a3f2b', '#44655a', '#4f6073'],
  shopAwnings: ['#3f7a56', '#3d6b8f', '#8e5a40', '#9ea3a2', '#2f6b4c'],
  roadPaint: '#d9d6c8',
};

export const RASTER = {
  ground: GROUND_COLOUR,
  patches: ['#8a8955', '#707443'],
  yard: '#9c8a60',
  water: '#6e6b45',
  shadow: '#1d2416',
  verge: '#5f7a34',
  shoulder: '#a47a55',
  roads: {
    primary: '#66646a',
    secondary: '#77746f',
    tertiary: '#7c7870',
    residential: '#8c857a',
    service: '#9b8c74',
    path: '#ab936c',
  } satisfies Record<RoadClass, string>,
};

export function roofColour(id: number): string {
  let share = (id >>> 11) % 100;
  for (const [colour, percent] of ROOF_COLOURS) {
    share -= percent;
    if (share < 0) return colour;
  }
  return ROOF_COLOURS[0][0];
}

export type Rgb = [number, number, number];

/** "#rrggbb" in sRGB as linear RGB from 0 to 1, the space of glTF vertex colours. */
export function linear(hex: string): Rgb {
  const channel = (at: number) => {
    const s = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}
