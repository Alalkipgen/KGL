/** The Scope overlay: the dark eyepiece around magnifying Scopes and each Scope's reticle. */
import { SIGHTS } from '../sim/weapons';
import { el } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
const RED = '#ff3b2f';

/** Reticles in a circle of radius 100, as SVG: [tag, attributes]. */
type Shape = [string, Record<string, string | number>];

const line = (x1: number, y1: number, x2: number, y2: number, width = 0.6, stroke = '#000'): Shape => [
  'line',
  { x1, y1, x2, y2, stroke, 'stroke-width': width },
];
const circle = (r: number, fill: string, stroke = 'none', width = 0, cy = 0): Shape => [
  'circle',
  { r, cy, fill, stroke, 'stroke-width': width },
];
/** Crosshair arms from `inner` out to the rim, with dots every `step`. */
const arms = (inner: number, step: number, dot: number): Shape[] => {
  const shapes: Shape[] = [
    line(-100, 0, -inner, 0),
    line(inner, 0, 100, 0),
    line(0, -100, 0, -inner),
    line(0, inner, 0, 100),
    line(-100, 0, -55, 0, 2),
    line(55, 0, 100, 0, 2),
    line(0, 55, 0, 100, 2),
  ];
  for (let at = step; dot && at < 55; at += step) {
    shapes.push(circle(dot, '#000', 'none', 0, at), ['circle', { r: dot, cx: at, fill: '#000' }]);
    shapes.push(['circle', { r: dot, cx: -at, fill: '#000' }]);
  }
  return shapes;
};

const RETICLES: Record<(typeof SIGHTS)[number]['name'], Shape[]> = {
  'Red Dot': [circle(1.6, RED)],
  Holo: [
    circle(12, 'none', RED, 1),
    circle(1.2, RED),
    line(-16, 0, -12, 0, 1, RED),
    line(12, 0, 16, 0, 1, RED),
    line(0, 12, 0, 16, 1, RED),
  ],
  '2×': [
    circle(90, 'none', '#000', 2),
    line(-18, 0, -5, 0, 1),
    line(5, 0, 18, 0, 1),
    line(0, 5, 0, 18, 1),
    circle(1.4, RED),
  ],
  '3×': [
    ['polyline', { points: '-6,8 0,0 6,8', fill: 'none', stroke: RED, 'stroke-width': 1.6 }],
    line(0, 14, 0, 96),
    line(-10, 24, 10, 24),
    line(-7, 36, 7, 36),
    line(-5, 48, 5, 48),
    line(-96, 0, -30, 0, 1.6),
    line(30, 0, 96, 0, 1.6),
  ],
  '4×': [...arms(6, 14, 0), circle(1.2, RED), line(-5, 14, 5, 14), line(-4, 26, 4, 26), line(-3, 38, 3, 38)],
  '6×': [...arms(4, 11, 1.1), circle(0.9, RED)],
  '8×': [...arms(3, 8, 0.8), circle(0.6, RED)],
};

export function createReticle() {
  const overlay = el('div', { class: 'hud-scope' });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-100 -100 200 200');
  const groups = SIGHTS.map(({ name }) => {
    const group = document.createElementNS(SVG, 'g');
    for (const [tag, attributes] of RETICLES[name]) {
      const shape = document.createElementNS(SVG, tag);
      for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, String(value));
      group.append(shape);
    }
    return group;
  });
  overlay.append(svg);
  overlay.hidden = true;
  let shown = -1;

  return {
    overlay,
    /** Shows the Scope at `index` of SIGHTS, or nothing for −1. */
    show(index: number) {
      if (index === shown) return;
      shown = index;
      overlay.hidden = index < 0;
      if (index < 0) return;
      overlay.dataset.sight = SIGHTS[index].name;
      svg.replaceChildren(groups[index]);
    },
  };
}
