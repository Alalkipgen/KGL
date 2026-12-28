/** World Pack layout, shared by Map Builder (writer) and the reader (ARCHITECTURE.md). */
export const MAGIC = 'KGLW';
export const FORMAT_VERSION = 1;
/** Magic, version, flags, origin, metres per degree and bounds; the section table follows. */
export const HEADER_BYTES = 56;
export const SECTION_ENTRY_BYTES = 12;
export const SECTIONS = ['RING', 'GRID', 'ROAD', 'SPWN', 'BLDG', 'SITE', 'STRS'] as const;
export type SectionId = (typeof SECTIONS)[number];

export const EDGE_BUILDING = 1;
export const EDGE_WATER = 2;
export const EDGE_BOUNDS = 3;
/** Edge height of the Tamu Core bounds: no ray passes over them. */
export const BOUNDS_HEIGHT = 1000;

export const SITE_KINDS = [
  'other',
  'worship',
  'market',
  'school',
  'health',
  'food',
  'lodging',
  'bank',
  'office',
  'transport',
  'place',
  'historic',
] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export const ROAD_CLASSES = ['primary', 'secondary', 'tertiary', 'residential', 'service', 'path'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];
/** Ground colour in sRGB, shared by the Ground Raster and the ground beyond the Tamu Core. */
export const GROUND_COLOUR = '#7d7f4b';
/** Road widths in metres, by class (DESIGN.md › Visual style). */
export const ROAD_WIDTHS: Record<RoadClass, number> = {
  primary: 8,
  secondary: 7,
  tertiary: 6,
  residential: 4.5,
  service: 3,
  path: 2,
};
