/**
 * Where the player put the Combat HUD's buttons, how big and how see-through they are and which are off,
 * kept on the phone, and the editor that changes it: start from a two, three or four finger grip, drag a
 * button, or pick it and move the sliders.
 */
import { el } from './dom';
import { strings } from './strings';

// A new name when the standard places move, so kept offsets do not push buttons onto each other.
const KEY = 'kgl.hud-layout';
/** Offsets from the standard place as shares of the screen, so they keep on any phone. */
export interface Spot {
  x: number;
  y: number;
  size: number;
  opacity: number;
  off: boolean;
}
type Layout = Partial<Record<string, Spot>>;

/** Buttons that are off until a grip or the player turns them on. */
const OFF = ['fireLeft'];
/** The one button that can never be turned off. */
const ALWAYS = 'fire';

/** Grips as changes to the standard layout: middles as shares of the screen. */
type Grip = Partial<Record<string, { cx?: number; cy?: number; off?: boolean }>>;
const GRIPS: [string, Grip][] = [
  // Two thumbs: the standard layout.
  [strings.fingers2, {}],
  // The left forefinger fires from the top left.
  [strings.fingers3, { fireLeft: { off: false } }],
  // The left forefinger fires and throws; the right one aims, changes Scope and jumps.
  [
    strings.fingers4,
    {
      fireLeft: { off: false },
      throw: { cx: 0.3, cy: 0.2 },
      next: { cx: 0.3, cy: 0.33 },
      aim: { cx: 0.91, cy: 0.33 },
      sight: { cx: 0.83, cy: 0.3 },
      jump: { cx: 0.74, cy: 0.31 },
    },
  ],
];

const SIZE = { min: 60, max: 180 };
const OPACITY = { min: 20, max: 100 };

function load(): Layout {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Layout;
    const layout: Layout = {};
    for (const [name, spot] of Object.entries(kept)) {
      const fine = spot && [spot.x, spot.y, spot.size, spot.opacity].every(Number.isFinite);
      if (fine) layout[name] = { ...spot, off: spot.off === true && name !== ALWAYS };
    }
    return layout;
  } catch {
    return {};
  }
}

function save(layout: Layout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // Private mode: the layout lasts for this visit only.
  }
}

function slider(name: string, { min, max }: typeof SIZE, moved: (value: number) => void) {
  const input = el('input');
  input.type = 'range';
  Object.assign(input, { min: String(min), max: String(max), step: '5' });
  input.setAttribute('aria-label', name);
  input.addEventListener('input', () => moved(Number(input.value)));
  return { input, row: el('label', {}, el('span', { text: name }), input) };
}

/** Applies the kept layout to `items` inside `hud` and returns the editor. */
export function createLayout(hud: HTMLElement, items: Record<string, HTMLElement>) {
  let layout = load();
  let picked = '';
  let drag: { id: number; x: number; y: number; from: Spot } | undefined;
  // The editor itself can be dragged off whatever it covers.
  let barDrag: { id: number; x: number; y: number } | undefined;
  const barAt = { x: 0, y: 0 };
  let finished: (() => void) | undefined;

  const standard = (name: string): Spot => ({ x: 0, y: 0, size: 1, opacity: 1, off: OFF.includes(name) });
  const spot = (name: string): Spot => (layout[name] ??= standard(name));
  function place(name: string) {
    const { style, classList } = items[name];
    const s = layout[name];
    classList.toggle('off', s?.off ?? OFF.includes(name));
    style.translate = s ? `${(s.x * 100).toFixed(2)}vw ${(s.y * 100).toFixed(2)}dvh` : '';
    style.scale = s && s.size !== 1 ? String(s.size) : '';
    style.opacity = s && s.opacity !== 1 ? String(s.opacity) : '';
  }
  Object.keys(items).forEach(place);

  const size = slider(strings.size, SIZE, (value) => change((s) => (s.size = value / 100)));
  const opacity = slider(strings.opacity, OPACITY, (value) => change((s) => (s.opacity = value / 100)));
  const hide = el('button', {
    text: strings.hide,
    onClick: () => {
      change((s) => (s.off = !s.off));
      pick(picked);
    },
  });

  /** Starts again from a grip. */
  function hold(grip: Grip) {
    pick('');
    layout = {};
    const names = Object.keys(items);
    names.forEach(place);
    for (const name of names) {
      const change = grip[name];
      if (!change) continue;
      const s = spot(name);
      s.off = change.off ?? s.off;
      if (change.cx === undefined || change.cy === undefined) continue;
      const box = items[name].getBoundingClientRect();
      s.x = change.cx - (box.x + box.width / 2) / innerWidth;
      s.y = change.cy - (box.y + box.height / 2) / innerHeight;
    }
    names.forEach(place);
    save(layout);
  }

  const bar = el(
    'div',
    { class: 'hud-edit-bar' },
    el(
      'div',
      {},
      ...GRIPS.map(([name, grip]) => el('button', { text: name, onClick: () => hold(grip) })),
      el('button', { class: 'primary', text: strings.done, onClick: () => close() }),
    ),
    el('div', {}, size.row, opacity.row, hide),
    el('p', { text: strings.dragButtons }),
  );

  function change(edit: (s: Spot) => void) {
    if (!picked) return;
    edit(spot(picked));
    place(picked);
    save(layout);
  }

  function pick(name: string) {
    if (picked) items[picked].classList.remove('picked');
    picked = name;
    size.input.disabled = opacity.input.disabled = !name;
    hide.disabled = !name || name === ALWAYS;
    hide.textContent = name && spot(name).off ? strings.show : strings.hide;
    if (!name) return;
    items[name].classList.add('picked');
    size.input.value = String(Math.round(spot(name).size * 100));
    opacity.input.value = String(Math.round(spot(name).opacity * 100));
  }

  // Capturing on the HUD, so no button acts while it is being moved.
  function down(event: PointerEvent) {
    const target = event.target as Element;
    const onBar = bar.contains(target);
    if (onBar && target.closest('button, label')) return;
    event.stopPropagation();
    event.preventDefault();
    if (onBar) {
      barDrag = { id: event.pointerId, x: event.clientX - barAt.x, y: event.clientY - barAt.y };
      bar.setPointerCapture(event.pointerId);
      return;
    }
    const name = Object.keys(items).find((key) => items[key].contains(target));
    if (!name) return;
    pick(name);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: { ...spot(name) } };
    items[name].setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (barDrag && event.pointerId === barDrag.id) {
      // Its middle stays on the screen.
      barAt.x = Math.max(-innerWidth * 0.45, Math.min(innerWidth * 0.55, event.clientX - barDrag.x));
      barAt.y = Math.max(-innerHeight / 2, Math.min(innerHeight / 2, event.clientY - barDrag.y));
      bar.style.translate = `${barAt.x}px ${barAt.y}px`;
    }
    if (!drag || event.pointerId !== drag.id) return;
    const s = spot(picked);
    s.x = drag.from.x + (event.clientX - drag.x) / innerWidth;
    s.y = drag.from.y + (event.clientY - drag.y) / innerHeight;
    place(picked);
    // Its middle stays on the screen.
    const box = items[picked].getBoundingClientRect();
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    s.x += (Math.max(0, Math.min(innerWidth, cx)) - cx) / innerWidth;
    s.y += (Math.max(0, Math.min(innerHeight, cy)) - cy) / innerHeight;
    place(picked);
  }
  function up(event: PointerEvent) {
    if (barDrag?.id === event.pointerId) barDrag = undefined;
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    save(layout);
  }

  function close() {
    pick('');
    drag = barDrag = undefined;
    bar.remove();
    hud.classList.remove('editing');
    hud.removeEventListener('pointerdown', down, true);
    hud.removeEventListener('pointermove', move, true);
    hud.removeEventListener('pointerup', up, true);
    hud.removeEventListener('pointercancel', up, true);
    finished?.();
  }

  return {
    /** Shows the editor until Done, then calls `done`. */
    open(done: () => void) {
      finished = done;
      pick('');
      hud.classList.add('editing');
      hud.append(bar);
      hud.addEventListener('pointerdown', down, true);
      hud.addEventListener('pointermove', move, true);
      hud.addEventListener('pointerup', up, true);
      hud.addEventListener('pointercancel', up, true);
    },
  };
}
