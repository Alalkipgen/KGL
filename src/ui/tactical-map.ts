/**
 * The Tactical Map: the whole town's Ground Raster over the fight, north up, with its best known places, the
 * player, the Squad, the story's objective, enemies the player knows of, Enemy Airstrikes and the Waypoint
 * Pin. A drag moves it, a pinch or the wheel zooms it and a tap drops the pin or takes it away. Its touches
 * stay off the game, which goes on underneath.
 */
import { CORE_HALF } from '../geo/areas';
import type { Combat } from '../sim/combat';
import type { Actor } from '../sim/sim-loop';
import { FLAG } from '../world/tamu-outpost';
import * as police from '../world/tamu-police-compound';
import { el, press } from './dom';
import { clampView, fitScale, panBy, placeLabels, toScreen, toWorld, zoomAt, type MapView } from './map-view';
import { eachSpotted, heading } from './minimap';
import { strings } from './strings';
import type { Objective } from './waypoint';

export interface Pin {
  x: number;
  z: number;
}

/** What the map shows of the fight. */
export interface MapScene {
  combat: Combat;
  player: Actor;
  objective: Objective | null;
}

/** Places on the map by name: the market, hospital and school from the map data, the story compounds. */
export const LANDMARKS: readonly { x: number; z: number; name: string }[] = [
  {
    ...police.toWorld(police.STATION.u, police.STATION.v),
    name: strings.mapPolice,
  },
  { x: FLAG.x, z: FLAG.z, name: strings.mapCheckpoint },
  { x: 192, z: 170, name: strings.mapMarket },
  { x: 630, z: -290, name: strings.mapHospital },
  { x: 565, z: -256, name: strings.mapSchool },
];

/** A finger may wander this far and still tap, CSS pixels. */
const TAP = 8;
/** A tap this close to the pin takes it away. */
const PIN_REACH = 18;
/** One press of + or −. */
const STEP = 1.6;
/** Center brings the player at least this close, times the whole-town view. */
const NEAR = 4;
/** Seconds between drawings while the fight goes on under the map. */
const EVERY = 1 / 30;
const NAME_FONT = '600 12px system-ui, sans-serif';

/** A button on the map, also worked by the keyboard. */
function tool(text: string, label: string, act: () => void) {
  const button = press('', text, act);
  button.setAttribute('aria-label', label);
  button.addEventListener('click', (event) => event.detail === 0 && act());
  return button;
}

export function createTacticalMap(host: HTMLElement, changed: (open: boolean) => void) {
  const canvas = el('canvas', { class: 'map-canvas' });
  const paint = canvas.getContext('2d')!;
  const view: MapView = { x: 0, z: 0, scale: 1 };
  const size = { w: 0, h: 0 };
  let ratio = 1;
  let ground: (CanvasImageSource & { width: number }) | undefined;
  /** The fight as last heard; empty until the first call of a fight. */
  const scene: Partial<MapScene> = {};
  let pin: Pin | null = null;
  let due = 0;
  /** A drag or the wheel moved the view; the next frame draws it, however many events came. */
  let dirty = false;
  /** Each landmark name's box, measured on the first drawing. */
  let widths: number[] | undefined;

  const title = el('b', { class: 'map-title', text: strings.tacticalMap });
  const hint = el('p', { class: 'map-hint', text: strings.mapHint });
  const tools = el(
    'div',
    { class: 'map-tools' },
    tool('×', strings.closeMap, () => close()),
    tool('+', strings.zoomIn, () => zoom(STEP)),
    tool('−', strings.zoomOut, () => zoom(1 / STEP)),
    tool(strings.center, strings.center, () => centre()),
  );
  const sheet = el(
    'div',
    { class: 'map-screen' },
    el('div', { class: 'map-frame' }, canvas, title, hint, tools),
  );
  /** Where the title, hint and buttons lie over the canvas, for the names to keep off. */
  let over: { x: number; y: number; w: number; h: number }[] = [];
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', strings.tacticalMap);
  sheet.hidden = true;
  host.append(sheet);

  /** Fingers on the map, and the one that may still turn out to be a tap. */
  const fingers = new Map<number, { x: number; y: number }>();
  let tap: { id: number; x: number; y: number } | null = null;
  /** The finger that went down outside the map, which closes it on lifting there. */
  let outside: number | null = null;

  const at = (event: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  canvas.addEventListener('pointerdown', (event) => {
    // Right and middle clicks neither pin nor drag.
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const point = at(event);
    tap = fingers.size ? null : { id: event.pointerId, ...point };
    fingers.set(event.pointerId, point);
  });
  canvas.addEventListener('pointermove', (event) => {
    const was = fingers.get(event.pointerId);
    if (!was) return;
    const now = at(event);
    if (tap?.id === event.pointerId && Math.hypot(now.x - tap.x, now.y - tap.y) > TAP) tap = null;
    // A finger that may still tap has not dragged yet.
    if (tap && fingers.size === 1) return;
    fingers.set(event.pointerId, now);
    if (fingers.size > 2) return;
    if (fingers.size === 1) panBy(view, size, now.x - was.x, now.y - was.y);
    else {
      let other = was;
      for (const [id, point] of fingers) if (id !== event.pointerId) other = point;
      const before = Math.hypot(was.x - other.x, was.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      panBy(view, size, (now.x - was.x) / 2, (now.y - was.y) / 2);
      if (before && after) zoomAt(view, size, after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    moved();
  });
  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    if (event.type === 'pointerup' && tap?.id === event.pointerId) drop(tap.x, tap.y);
    tap = null;
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('lostpointercapture', lift);
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const { x, y } = at(event);
      // Lines, as some browsers report them, are far longer steps than pixels.
      zoomAt(view, size, Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0015)), x, y);
      moved();
    },
    { passive: false },
  );
  sheet.addEventListener('pointerdown', (event) => {
    // Only a finger or the left button on the backdrop closes the map.
    if (event.target !== sheet || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    outside = event.pointerId;
  });
  sheet.addEventListener('pointerup', (event) => {
    if (event.target === sheet && event.pointerId === outside) close();
    outside = null;
  });
  sheet.addEventListener('pointercancel', () => (outside = null));
  window.addEventListener('resize', () => {
    if (sheet.hidden) return;
    measure();
    draw();
  });

  /** Sizes the canvas to its place, no sharper than twice CSS pixels. */
  function measure() {
    size.w = canvas.clientWidth;
    size.h = canvas.clientHeight;
    if (!size.w || !size.h) return;
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * ratio);
    canvas.height = Math.round(size.h * ratio);
    over = [title, hint, tools].map((node) => ({
      x: node.offsetLeft,
      y: node.offsetTop,
      w: node.offsetWidth,
      h: node.offsetHeight,
    }));
    clampView(view, size);
  }

  /** After a drag or the wheel: the zoom is readable at once and the next frame draws. */
  function moved() {
    // Not laid out, there is no zoom to tell and nothing to draw.
    if (!size.w || !size.h) return;
    noteZoom();
    dirty = true;
  }

  function zoom(factor: number) {
    zoomAt(view, size, factor, size.w / 2, size.h / 2);
    draw();
  }

  function centre() {
    if (!scene.player) return;
    view.scale = Math.max(view.scale, fitScale(size) * NEAR);
    view.x = scene.player.x;
    view.z = scene.player.z;
    clampView(view, size);
    draw();
  }

  /** A tap: on the pin takes it away, anywhere else in town puts it there. */
  function drop(px: number, py: number) {
    const shown = pin && toScreen(view, size, pin.x, pin.z);
    if (shown && Math.hypot(shown.x - px, shown.y - py) < PIN_REACH) pin = null;
    else {
      const spot = toWorld(view, size, px, py);
      if (Math.abs(spot.x) <= CORE_HALF && Math.abs(spot.z) <= CORE_HALF) pin = spot;
    }
    draw();
  }

  function dot(x: number, y: number, radius: number, colour: string) {
    paint.fillStyle = colour;
    paint.strokeStyle = 'rgb(0 0 0 / 70%)';
    paint.lineWidth = 1;
    paint.beginPath();
    paint.arc(x, y, radius, 0, Math.PI * 2);
    paint.fill();
    paint.stroke();
  }

  function drawGround() {
    paint.fillStyle = '#242923';
    paint.fillRect(0, 0, size.w, size.h);
    if (!ground) return;
    const metre = ground.width / (2 * CORE_HALF);
    const from = toWorld(view, size, 0, 0);
    const to = toWorld(view, size, size.w, size.h);
    // Only the part of the town on screen.
    const x = Math.max(from.x, -CORE_HALF);
    const z = Math.max(from.z, -CORE_HALF);
    const w = Math.min(to.x, CORE_HALF) - x;
    const h = Math.min(to.z, CORE_HALF) - z;
    if (w <= 0 || h <= 0) return;
    const corner = toScreen(view, size, x, z);
    // prettier-ignore
    paint.drawImage(ground, (x + CORE_HALF) * metre, (z + CORE_HALF) * metre, w * metre, h * metre,
      corner.x, corner.y, w * view.scale, h * view.scale);
  }

  function drawNames() {
    paint.font = NAME_FONT;
    paint.textBaseline = 'middle';
    paint.textAlign = 'left';
    const wide = (widths ??= LANDMARKS.map(({ name }) => Math.ceil(paint.measureText(name).width) + 10));
    const names = LANDMARKS.map(({ x, z }, i) => ({ ...toScreen(view, size, x, z), w: wide[i], h: 18 }));
    const placed = placeLabels(names, size, over);
    placed.forEach((spot, i) => {
      if (!spot) return;
      const { x, y, w, h } = names[i];
      if (spot.far) {
        paint.strokeStyle = 'rgb(255 255 255 / 70%)';
        paint.lineWidth = 1;
        paint.beginPath();
        paint.moveTo(x, y);
        paint.lineTo(spot.x + w / 2, spot.y + h / 2);
        paint.stroke();
      }
      paint.fillStyle = 'rgb(12 15 18 / 78%)';
      paint.beginPath();
      // Older iOS Safari and Android WebViews have no roundRect.
      if (typeof paint.roundRect === 'function') paint.roundRect(spot.x, spot.y, w, h, 4);
      else paint.rect(spot.x, spot.y, w, h);
      paint.fill();
      paint.fillStyle = '#f2f2ee';
      paint.fillText(LANDMARKS[i].name, spot.x + 5, spot.y + h / 2 + 0.5);
    });
    for (const { x, y } of names) dot(x, y, 3.5, '#f2f2ee');
  }

  function drawPin(x: number, y: number) {
    paint.fillStyle = '#ff4fd8';
    paint.strokeStyle = '#fff';
    paint.lineWidth = 1.5;
    paint.beginPath();
    paint.moveTo(x, y);
    paint.arc(x, y - 13, 7, Math.PI * 0.82, Math.PI * 2.18);
    paint.closePath();
    paint.fill();
    paint.stroke();
    dot(x, y - 13, 2.5, '#fff');
  }

  function draw() {
    const { combat, player, objective } = scene;
    if (sheet.hidden || !size.w || !size.h || !combat || !player) return;
    dirty = false;
    due = EVERY;
    const now = performance.now();
    paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawGround();
    const me = toScreen(view, size, player.x, player.z);
    const goal = objective && toScreen(view, size, objective.x, objective.z);
    const { raid } = combat.state;
    if (raid.warning > 0) {
      const { x, y } = toScreen(view, size, raid.x, raid.z);
      paint.fillStyle = 'rgb(255 48 32 / 25%)';
      paint.strokeStyle = '#ff3020';
      paint.lineWidth = 2;
      paint.beginPath();
      paint.arc(x, y, Math.max(12 * view.scale, 7), 0, Math.PI * 2);
      paint.fill();
      paint.stroke();
    }
    if (goal) {
      paint.strokeStyle = '#ffd257';
      paint.lineWidth = 2;
      paint.setLineDash([7, 5]);
      paint.beginPath();
      paint.moveTo(me.x, me.y);
      paint.lineTo(goal.x, goal.y);
      paint.stroke();
      paint.setLineDash([]);
    }
    drawNames();
    eachSpotted(combat, (bot) => {
      const { x, y } = toScreen(view, size, bot.x, bot.z);
      dot(x, y, 3.5, '#ff4a32');
    });
    // A DOWN squadmate flashes amber and red.
    const beat = (now % 800) / 800;
    for (const mate of combat.squad) {
      if (!mate.active || mate.lost) continue;
      const { x, y } = toScreen(view, size, mate.x, mate.z);
      if (!mate.down) dot(x, y, 4.5, '#3fe0b0');
      else dot(x, y, 5 + 2 * Math.sin(beat * Math.PI), beat < 0.5 ? '#ffb020' : '#ff3b30');
    }
    if (pin) {
      const { x, y } = toScreen(view, size, pin.x, pin.z);
      drawPin(x, y);
    }
    if (goal) {
      const r = 8 + 2 * Math.sin(now / 180);
      paint.fillStyle = '#ffc23c';
      paint.strokeStyle = '#2f7bff';
      paint.lineWidth = 3;
      paint.beginPath();
      paint.moveTo(goal.x, goal.y - r);
      paint.lineTo(goal.x + r, goal.y);
      paint.lineTo(goal.x, goal.y + r);
      paint.lineTo(goal.x - r, goal.y);
      paint.closePath();
      paint.fill();
      paint.stroke();
    }
    heading(paint, me.x, me.y, player.yaw, 1.4);
    noteZoom();
    note('pin', pin ? `${Math.round(pin.x)},${Math.round(pin.z)}` : '');
  }

  /** What the map shows, readable by tests; written only when it changes. */
  function note(key: string, value: string) {
    if (sheet.dataset[key] !== value) sheet.dataset[key] = value;
  }

  const noteZoom = () => note('zoom', (view.scale / fitScale(size)).toFixed(2));

  function close() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    dirty = false;
    // Frees the drawing's memory until the map is opened again.
    canvas.width = canvas.height = 0;
    fingers.clear();
    tap = outside = null;
    changed(false);
  }

  return {
    setGround(image: CanvasImageSource & { width: number }) {
      ground = image;
    },
    get open() {
      return !sheet.hidden;
    },
    get pin() {
      return pin;
    },
    /** Shows the whole town. */
    show() {
      if (!sheet.hidden || !scene.combat || scene.combat.state.status === 'over') return;
      sheet.hidden = false;
      view.x = view.z = 0;
      view.scale = 0;
      measure();
      fingers.clear();
      tap = outside = null;
      draw();
      changed(true);
    },
    close,
    /** Keeps the fight on the map up to date; `seconds` since the last call. */
    update(combat: Combat, player: Actor, objective: Objective | null, seconds: number) {
      scene.combat = combat;
      scene.player = player;
      scene.objective = objective;
      if (sheet.hidden) return;
      if (combat.state.status === 'over') return close();
      // A moved view draws on this frame; the fight alone at most every EVERY.
      if ((due -= seconds) > 0 && !dirty) return;
      draw();
    },
    /** A new fight: no pin and nothing open. */
    reset() {
      close();
      pin = null;
      scene.combat = scene.player = undefined;
    },
  };
}
