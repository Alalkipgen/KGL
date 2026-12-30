/** World Pack layout, shared by Map Builder (writer) and the reader (ARCHITECTURE.md). */
export const MAGIC = 'KGLW';
export const FORMAT_VERSION = 2;
/** Magic, version, flags, origin, metres per degree and bounds; the section table follows. */
export const HEADER_BYTES = 56;
export const SECTION_ENTRY_BYTES = 12;
export const SECTIONS = ['RING', 'GRID', 'ROAD', 'SPWN', 'BLDG', 'SITE', 'STRS', 'TRNK'] as const;
export type SectionId = (typeof SECTIONS)[number];

export const EDGE_BUILDING = 1;
export const EDGE_WATER = 2;
export const EDGE_BOUNDS = 3;
/** Edge height of the Tamu Core bounds: no ray passes over them. */
export const BOUNDS_HEIGHT = 1000;
/** A ray hit on a tree trunk or utility pole, which the World Pack keeps as circles, not edges. */
export const HIT_TRUNK = 4;
/** A TRNK record: x and z as i16 in 1/TRUNK_UNIT m, then radius in cm and height in dm as u8. */
export const TRUNK_BYTES = 6;
export const TRUNK_UNIT = 32;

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
/**
 * Surface codes in the Render Pack's vertex alpha, for the render shader: the surface times SURFACE_SPAN,
 * plus 1 + the bay coordinate along a wall (0 at one end, the bay count at the other), so windows need no UVs.
 */
export const SURFACE = {
  painted: 0,
  shuttered: 1,
  timber: 2,
  planks: 3,
  metal: 4,
  door: 5,
  foliage: 6,
  plain: 7,
} as const;
export const SURFACE_SPAN = 32;
export const MAX_BAYS = SURFACE_SPAN - 2;
export const surfaceCode = (surface: number, bay = 0) => surface * SURFACE_SPAN + 1 + bay;
/**
 * Props in the Render Pack: points the game turns into plants, utility poles and Street Things. Each carries
 * four bytes. A plant has its kind, scale × 100 and tint; a pole the wire length in quarter metres (0 for
 * none) and the heading to the next pole as 16 bits of a turn; a Street Thing a variant (paint, or a width in
 * quarter metres) and the heading its front faces, as 16 bits of a turn.
 */
export const PROP = {
  tree: 0,
  banana: 1,
  bamboo: 2,
  palm: 3,
  shade: 4,
  pole: 5,
  bike: 6,
  tuktuk: 7,
  truck: 8,
  cow: 9,
  stall: 10,
  post: 11,
  tower: 12,
  gate: 13,
  welcome: 14,
  shopSign: 15,
  balcony: 16,
  goods: 17,
  /** A shop sign mounted above an awning. */
  shopSignHigh: 18,
} as const;
/** Kinds with a heading and a variant in place of a scale and tint. */
export const FIRST_STREET_THING = PROP.bike;
/** Painted shop names, in the atlas's order; a shop sign's variant is the name × 4 plus its width's place. */
export const SHOP_NAMES = 41;
/** Metres a shop sign can be across. */
export const SHOP_SIGN_WIDTHS = [2.2, 2.9, 3.6, 4.3] as const;
/** Road widths in metres, by class (DESIGN.md › Visual style). */
export const ROAD_WIDTHS: Record<RoadClass, number> = {
  primary: 8,
  secondary: 7,
  tertiary: 6,
  residential: 4.5,
  service: 3,
  path: 2,
};
