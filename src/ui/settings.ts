/** What the player set, kept on the phone, and the Settings Screen rows that change it. */
import { el } from './dom';
import { strings } from './strings';

const KEY = 'kgl.settings';
/** Gyroscope sensitivity in percent: 100 turns the view as far as the phone turns. */
const SENSITIVITY = { min: 10, max: 400, step: 10, start: 100 };

export interface Settings {
  gyro: boolean;
  gyroSensitivity: number;
}

export function loadSettings(): Settings {
  const settings = { gyro: false, gyroSensitivity: SENSITIVITY.start };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    settings.gyro = kept.gyro === true;
    const { min, max } = SENSITIVITY;
    const percent = Number(kept.gyroSensitivity);
    if (percent >= min && percent <= max) settings.gyroSensitivity = percent;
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

/** Gyroscope On and Off, and its sensitivity. `ask` runs inside the tap that turns it on. */
export function settingsRows(settings: Settings, ask: () => Promise<boolean>, changed: () => void) {
  const on = el('button', { text: strings.on, onClick: () => void turn(true) });
  const off = el('button', { text: strings.off, onClick: () => void turn(false) });
  const slider = el('input');
  slider.type = 'range';
  slider.min = String(SENSITIVITY.min);
  slider.max = String(SENSITIVITY.max);
  slider.step = String(SENSITIVITY.step);
  slider.value = String(settings.gyroSensitivity);
  slider.setAttribute('aria-label', strings.sensitivity);
  const percent = el('output');

  function show() {
    for (const [button, chosen] of [
      [on, settings.gyro],
      [off, !settings.gyro],
    ] as const) {
      button.classList.toggle('chosen', chosen);
      button.setAttribute('aria-pressed', String(chosen));
    }
    slider.disabled = !settings.gyro;
    percent.textContent = `${settings.gyroSensitivity}%`;
  }
  function keep() {
    save(settings);
    changed();
    show();
  }
  async function turn(gyro: boolean) {
    if (gyro && !(await ask())) return;
    settings.gyro = gyro;
    keep();
  }
  slider.addEventListener('input', () => {
    settings.gyroSensitivity = Number(slider.value);
    keep();
  });
  show();

  return [
    el('div', { class: 'setting' }, el('span', { text: strings.gyro }), on, off),
    el('div', { class: 'setting' }, el('span', { text: strings.sensitivity }), slider, percent),
  ];
}
