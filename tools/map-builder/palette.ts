/** Colours of the Render Pack and Ground Raster, authored in sRGB (DESIGN.md › Visual style). */
import { GROUND_COLOUR, type RoadClass } from '../../src/world/format.ts';

export const WALL_COLOURS = ['#e8dcc0', '#ecebe6', '#e9d99a', '#c5d6b4', '#8a6a4a'];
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
};

export const RASTER = {
  ground: GROUND_COLOUR,
  patches: ['#8a8955', '#707443'],
  yard: '#9c8a60',
  water: '#6e6b45',
  roads: {
    primary: '#46464a',
    secondary: '#77767a',
    tertiary: '#77767a',
    residential: '#a5644a',
    service: '#a5644a',
    path: '#b09a6e',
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
