/**
 * The sums behind the Tactical Map and the waypoints: which part of the town is on screen and how large,
 * zooming about a point, names that keep off each other, and marks held at an edge. No DOM here.
 */
import { CORE_HALF } from '../geo/areas';

/** The world point in the middle of the map and CSS pixels per metre. */
export interface MapView {
  x: number;
  z: number;
  scale: number;
}

export interface Size {
  w: number;
  h: number;
}

/** Closest zoom: a dot stays a dot and the Ground Raster stays readable. */
export const MAX_SCALE = 2.5;

export const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** A map not yet laid out; moving or zooming it, or one with no scale, would divide by nothing. */
const flat = ({ w, h }: Size) => !(w > 0 && h > 0);

/** The scale at which the whole town shows. */
export const fitScale = ({ w, h }: Size) => Math.min(w, h) / (2 * CORE_HALF);

/** Where one axis of the middle may be: the town covers the view, or sits in its middle if narrower. */
function onTown(at: number, span: number) {
  const slack = CORE_HALF - span / 2;
  return slack <= 0 ? 0 : clamp(at, -slack, slack);
}

export function clampView(view: MapView, size: Size): MapView {
  if (flat(size)) return view;
  const least = fitScale(size);
  view.scale = clamp(view.scale, least, Math.max(MAX_SCALE, least));
  view.x = onTown(view.x, size.w / view.scale);
  view.z = onTown(view.z, size.h / view.scale);
  return view;
}

export const toScreen = (view: MapView, size: Size, x: number, z: number) => ({
  x: size.w / 2 + (x - view.x) * view.scale,
  y: size.h / 2 + (z - view.z) * view.scale,
});

export const toWorld = (view: MapView, size: Size, px: number, py: number) => ({
  x: view.x + (px - size.w / 2) / view.scale,
  z: view.z + (py - size.h / 2) / view.scale,
});

/** Zooms by `factor`, keeping the world point under (px, py) where it is. */
export function zoomAt(view: MapView, size: Size, factor: number, px: number, py: number): MapView {
  if (flat(size) || !(view.scale > 0)) return view;
  const at = toWorld(view, size, px, py);
  view.scale = clamp(view.scale * factor, fitScale(size), Math.max(MAX_SCALE, fitScale(size)));
  view.x = at.x - (px - size.w / 2) / view.scale;
  view.z = at.z - (py - size.h / 2) / view.scale;
  return clampView(view, size);
}

/** Drags the map by screen pixels. */
export function panBy(view: MapView, size: Size, dx: number, dy: number): MapView {
  if (flat(size) || !(view.scale > 0)) return view;
  view.x -= dx / view.scale;
  view.z -= dy / view.scale;
  return clampView(view, size);
}

/** A name to place beside its dot at (x, y), `w` by `h` pixels. */
export interface Named {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Top left corner of a placed name; `far` ones want a line back to their dot. */
export interface Placed {
  x: number;
  y: number;
  far: boolean;
}

/** Gaps from dot to name, tried in turn, on the right, left, below and above. */
const GAPS = [8, 22, 38, 56];

const overlap = (a: Named, b: Named) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Places each name clear of the names before it, of every dot and of the boxes in `over`, inside the view. A
 * dot outside the view gets no name. With no clear spot left, a name goes to the right of its dot, held inside
 * the view.
 */
export function placeLabels(
  names: readonly Named[],
  size: Size,
  over: readonly Named[] = [],
): (Placed | null)[] {
  const shown = ({ x, y }: Named) => x >= 0 && y >= 0 && x <= size.w && y <= size.h;
  const taken: Named[] = [
    ...over,
    ...names.filter(shown).map(({ x, y }) => ({ x: x - 5, y: y - 5, w: 10, h: 10 })),
  ];
  return names.map((name) => {
    if (!shown(name)) return null;
    const { x, y, w, h } = name;
    for (const gap of GAPS) {
      for (const at of [
        { x: x + gap, y: y - h / 2 },
        { x: x - gap - w, y: y - h / 2 },
        { x: x - w / 2, y: y + gap },
        { x: x - w / 2, y: y - gap - h },
      ]) {
        const box = { ...at, w, h };
        if (at.x < 2 || at.y < 2 || at.x + w > size.w - 2 || at.y + h > size.h - 2) continue;
        if (taken.some((other) => overlap(box, other))) continue;
        taken.push(box);
        return { ...at, far: gap > GAPS[0] };
      }
    }
    return {
      x: clamp(x + GAPS[0], 2, Math.max(2, size.w - w - 2)),
      y: clamp(y - h / 2, 2, Math.max(2, size.h - h - 2)),
      far: false,
    };
  });
}

/** An offset (dx, dy) from a round map's middle, held within `radius`; `out` when it was beyond. */
export function held(dx: number, dy: number, radius: number) {
  const away = Math.hypot(dx, dy);
  if (away <= radius) return { x: dx, y: dy, out: false };
  return { x: (dx / away) * radius, y: (dy / away) * radius, out: true };
}
