/** What the player set, kept on the phone, and the Settings Screen rows that change it. */
import { el } from './dom';
import { strings } from './strings';

const KEY = 'kgl.settings';
const BEST = 'kgl.best';

/** Sensitivities in percent. At 100 the view turns 0.22° per dp dragged, and as far as the phone turns. */
const TOUCH = { min: 10, max: 300, step: 10 };
const GYRO = { min: 10, max: 400, step: 10 };
const SCOPE = { min: 20, max: 300, step: 10 };
type Range = typeof TOUCH;

export interface Settings {
  touchSensitivity: number;
  gyro: boolean;
  gyroSensitivity: number;
  /** In a battle, fire by itself while a Bot is under the crosshair. */
  autoFire: boolean;
  sound: boolean;
  /** Always look through the eyes, instead of from behind the shoulder. */
  firstPerson: boolean;
  /** While aiming through a Scope, on top of the slowing that matches the magnification. */
  scopeSensitivity: number;
}

export function loadSettings(): Settings {
  const settings = {
    touchSensitivity: 100,
    gyro: false,
    gyroSensitivity: 100,
    autoFire: true,
    sound: true,
    firstPerson: false,
    scopeSensitivity: 100,
  };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const inside = (value: unknown, { min, max }: Range) =>
      typeof value === 'number' && value >= min && value <= max ? value : 100;
    settings.touchSensitivity = inside(kept.touchSensitivity, TOUCH);
    settings.gyro = kept.gyro === true;
    settings.gyroSensitivity = inside(kept.gyroSensitivity, GYRO);
    settings.autoFire = kept.autoFire !== false;
    settings.sound = kept.sound !== false;
    settings.firstPerson = kept.firstPerson === true;
    settings.scopeSensitivity = inside(kept.scopeSensitivity, SCOPE);
  } catch {
    // No storage, or something else under the key: start from the defaults.
  }
  return settings;
}

function save(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
}

/** A named slider row showing its value in percent. */
function slider(name: string, { min, max, step }: Range, value: number, moved: (value: number) => void) {
  const input = el('input');
  input.type = 'range';
  Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
  input.setAttribute('aria-label', name);
  const percent = el('output', { text: `${value}%` });
  input.addEventListener('input', () => {
    percent.textContent = `${input.value}%`;
    moved(Number(input.value));
  });
  return { input, row: el('div', { class: 'setting' }, el('span', { text: name }), input, percent) };
}

/** A named On and Off pair. `set` may refuse by resolving false. */
function toggle(name: string, on: () => boolean, set: (value: boolean) => Promise<boolean> | boolean) {
  const yes = el('button', { text: strings.on, onClick: () => void choose(true) });
  const no = el('button', { text: strings.off, onClick: () => void choose(false) });
  function show() {
    for (const [button, chosen] of [
      [yes, on()],
      [no, !on()],
    ] as const) {
      button.classList.toggle('chosen', chosen);
      button.setAttribute('aria-pressed', String(chosen));
    }
  }
  async function choose(value: boolean) {
    if (!(await set(value))) return;
    show();
  }
  show();
  return el('div', { class: 'setting' }, el('span', { text: name }), yes, no);
}

/**
 * The rows of the Settings Screen. The touch rows are for `touchScreen`s only. `ask` is left out without
 * a motion sensor; it runs inside the tap that turns the Gyroscope on.
 */
export function settingsRows(
  settings: Settings,
  changed: () => void,
  touchScreen: boolean,
  ask?: () => Promise<boolean>,
): Node[] {
  const keep = () => {
    save(settings);
    changed();
  };
  const flag = (name: string, key: 'autoFire' | 'sound' | 'firstPerson') =>
    toggle(
      name,
      () => settings[key],
      (value) => {
        settings[key] = value;
        keep();
        return true;
      },
    );
  const scope = slider(strings.scopeSensitivity, SCOPE, settings.scopeSensitivity, (value) => {
    settings.scopeSensitivity = value;
    keep();
  });
  const common = [
    flag(strings.firstPerson, 'firstPerson'),
    scope.row,
    flag(strings.autoFire, 'autoFire'),
    flag(strings.sound, 'sound'),
  ];
  if (!touchScreen) return common;

  const touch = slider(strings.touchSensitivity, TOUCH, settings.touchSensitivity, (value) => {
    settings.touchSensitivity = value;
    keep();
  });
  if (!ask) return [touch.row, ...common];

  const gyro = slider(strings.gyroSensitivity, GYRO, settings.gyroSensitivity, (value) => {
    settings.gyroSensitivity = value;
    keep();
  });
  const gyroToggle = toggle(
    strings.gyro,
    () => settings.gyro,
    async (enable) => {
      if (enable && !(await ask())) return false;
      settings.gyro = enable;
      gyro.input.disabled = !enable;
      keep();
      return true;
    },
  );
  gyro.input.disabled = !settings.gyro;
  return [touch.row, gyroToggle, gyro.row, ...common];
}

/** Keeps the best score of each difficulty on the phone and returns it, `score` counted. */
export function keepBest(difficulty: string, score: number): number {
  try {
    const kept = JSON.parse(localStorage.getItem(BEST) ?? '{}') as Record<string, unknown>;
    const before = Number(kept[difficulty]) || 0;
    if (score > before) localStorage.setItem(BEST, JSON.stringify({ ...kept, [difficulty]: score }));
    return Math.max(before, score);
  } catch {
    return score;
  }
}
