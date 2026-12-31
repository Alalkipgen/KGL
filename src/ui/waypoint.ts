/**
 * The on-screen waypoint of a Story Mission's objective: a diamond over the spot with its name and how far
 * it is, or an arrow at the screen's edge pointing to it. The corner map and the Tactical Map share which
 * spot that is.
 */
import type { ScreenPoint, View } from '../render/view';
import type { MissionStatus } from '../sim/combat';
import { el } from './dom';
import { clamp } from './map-view';
import { strings } from './strings';

export interface Objective {
  x: number;
  /** Height the diamond floats at, metres. */
  y: number;
  z: number;
  label: string;
}

const NAMES: Record<MissionStatus['phase'], string> = {
  breach: strings.wpBreach,
  hold: strings.wpClear,
  capture: strings.wpCapture,
  unlock: strings.wpOpen,
  escort: strings.wpExtract,
};

/** What the story asks for now, written into `out`; null in the waves. */
export function objectiveOf(mission: MissionStatus | null | undefined, out: Objective): Objective | null {
  if (!mission) return null;
  const { story, phase } = mission;
  out.x = mission.x;
  out.z = mission.z;
  // The flag flies well above the ground.
  out.y = phase === 'capture' ? 4 : 2.2;
  out.label = story === 'rescue' && phase === 'breach' ? strings.wpRescue : NAMES[phase];
  return out;
}

/** Where the waypoint may sit, percent of the screen: clear of the status lines and the bottom buttons. */
const EDGE = { left: 12, right: 88, top: 20, bottom: 64 };
/** A spot this near the sides still counts as in view; further out, an arrow points to it. */
const SEEN = { left: 2, right: 98, top: 4, bottom: 90 };
/** Arrows circle the view this far out, percent, clear of the buttons at the sides. */
const RING = 28;

export interface Mark {
  /** Percent from the top left. */
  x: number;
  y: number;
  /** Radians clockwise from up, where an edge arrow points; null when the spot is in view. */
  arrow: number | null;
}

/**
 * Where to draw a waypoint seen at `screen`, `bearing` radians clockwise from straight ahead. A spot above or
 * below the view gets an arrow toward it on screen, `aspect` being the view's width over its height.
 */
export function placeMark(screen: ScreenPoint, bearing: number, out: Mark, aspect = 1): Mark {
  const seen =
    !screen.behind &&
    screen.x >= SEEN.left &&
    screen.x <= SEEN.right &&
    screen.y >= SEEN.top &&
    screen.y <= SEEN.bottom;
  // Above or below the view, the way to it is up or down the screen, not round the compass.
  const way =
    !screen.behind && (screen.y < SEEN.top || screen.y > SEEN.bottom)
      ? Math.atan2((screen.x - 50) * aspect, -(screen.y - 50))
      : bearing;
  out.x = clamp(seen ? screen.x : 50 + Math.sin(way) * RING, EDGE.left, EDGE.right);
  out.y = clamp(seen ? screen.y : 50 - Math.cos(way) * RING, EDGE.top, EDGE.bottom);
  out.arrow = seen ? null : way;
  return out;
}

export interface WaypointControls {
  project: View['project'];
  aim: View['aim'];
}

/** Nearer than this, the player is there and the mark would only block the view. */
const ARRIVED = 2.5;

export function createWaypoint({ project, aim }: WaypointControls) {
  const arrow = el('i', { class: 'hud-wp-arrow' });
  const text = el('span');
  const node = el('div', { class: 'hud-waypoint' }, arrow, el('i', { class: 'hud-wp-mark' }), text);
  node.hidden = true;
  const point: ScreenPoint = { x: 0, y: 0, behind: false };
  const look = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  const mark: Mark = { x: 0, y: 0, arrow: null };
  /** What the page shows, so a quiet frame costs no layout. */
  let shownAt = '';
  let shownText = '';
  let shownTurn = '';

  const hide = () => {
    if (!node.hidden) node.hidden = true;
  };

  return {
    element: node,
    hide,
    /** Puts the mark for `objective`, seen from the player at (px, pz); only changes reach the page. */
    update(objective: Objective | null, px: number, pz: number) {
      const away = objective ? Math.hypot(objective.x - px, objective.z - pz) : 0;
      if (!objective || away < ARRIVED) return hide();
      project(objective.x, objective.y, objective.z, point);
      aim(look);
      const tx = objective.x - look.x;
      const tz = objective.z - look.z;
      // Right of straight ahead is positive; a view looking due north has East on its right.
      const bearing = Math.atan2(tz * look.dx - tx * look.dz, tx * look.dx + tz * look.dz);
      placeMark(point, bearing, mark, window.innerWidth / (window.innerHeight || 1));
      // Kept a label's half width off the sides.
      const x = Math.round(clamp((mark.x / 100) * window.innerWidth, 90, window.innerWidth - 90));
      const y = Math.round((mark.y / 100) * window.innerHeight);
      const at = `translate(${x}px, ${y}px)`;
      const says = `${objective.label} · ${Math.round(away)}m`;
      const turn = mark.arrow === null ? '' : `rotate(${mark.arrow.toFixed(2)}rad)`;
      if (at !== shownAt) node.style.transform = shownAt = at;
      if (says !== shownText) text.textContent = shownText = says;
      if (turn !== shownTurn) {
        arrow.style.transform = shownTurn = turn;
        node.classList.toggle('away', !!turn);
      }
      // Over the crosshair it fades, so aiming stays clear.
      node.classList.toggle('near', Math.abs(mark.x - 50) < 8 && Math.abs(mark.y - 50) < 12);
      if (node.hidden) node.hidden = false;
    },
  };
}
