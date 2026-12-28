/** What the player set, kept on the phone, and the Settings Screen rows that change it. */
import { el } from './dom';
import { strings } from './strings';

const KEY = 'kgl.settings';

/** Sensitivities in percent. At 100 the view turns 0.22° per dp dragged, and as far as the phone turns. */
const TOUCH = { min: 10, max: 300, step: 10 };
const GYRO = { min: 10, max: 400, step: 10 };
type Range = typeof TOUCH;

export interface Settings {
  touchSensitivity: number;
  gyro: boolean;
  gyroSensitivity: number;
}

export function loadSettings(): Settings {
  const settings = { touchSensitivity: 100, gyro: false, gyroSensitivity: 100 };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const inside = (value: unknown, { min, max }: Range) =>
      typeof value === 'number' && value >= min && value <= max ? value : 100;
    settings.touchSensitivity = inside(kept.touchSensitivity, TOUCH);
    settings.gyro = kept.gyro === true;
    settings.gyroSensitivity = inside(kept.gyroSensitivity, GYRO);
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

/**
 * The rows of the Settings Screen. `ask` is left out without a motion sensor; it runs inside the tap
 * that turns the Gyroscope on.
 */
export function settingsRows(settings: Settings, changed: () => void, ask?: () => Promise<boolean>): Node[] {
  const keep = () => {
    save(settings);
    changed();
  };
  const touch = slider(strings.touchSensitivity, TOUCH, settings.touchSensitivity, (value) => {
    settings.touchSensitivity = value;
    keep();
  });
  if (!ask) return [touch.row];

  const gyro = slider(strings.gyroSensitivity, GYRO, settings.gyroSensitivity, (value) => {
    settings.gyroSensitivity = value;
    keep();
  });
  const on = el('button', { text: strings.on, onClick: () => void turn(true) });
  const off = el('button', { text: strings.off, onClick: () => void turn(false) });
  function show() {
    for (const [button, chosen] of [
      [on, settings.gyro],
      [off, !settings.gyro],
    ] as const) {
      button.classList.toggle('chosen', chosen);
      button.setAttribute('aria-pressed', String(chosen));
    }
    gyro.input.disabled = !settings.gyro;
  }
  async function turn(enable: boolean) {
    if (enable && !(await ask!())) return;
    settings.gyro = enable;
    keep();
    show();
  }
  show();
  return [touch.row, el('div', { class: 'setting' }, el('span', { text: strings.gyro }), on, off), gyro.row];
}
