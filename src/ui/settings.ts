/** What the player set, kept on the phone, and the Settings Screen rows that change it. */
import { CHARACTERS, type CharacterId } from '../render/characters';
import type { GraphicsMode } from '../render/graphics-mode';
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
  /** In a battle, fire by itself while a Bot is under the crosshair; off until turned on. */
  autoFire: boolean;
  /** In a battle, bend shots onto a Bot near the crosshair. */
  aimAssist: boolean;
  sound: boolean;
  /** Always look through the eyes, instead of from behind the shoulder. */
  firstPerson: boolean;
  /** While aiming through a Scope, on top of the slowing that matches the magnification. */
  scopeSensitivity: number;
  /** HD 3D, which downloads the HD Pack on the first visit, or Classic for weaker phones. */
  graphics: GraphicsMode;
  /** The player picked `graphics` here; otherwise HD 3D is used. */
  graphicsChosen: boolean;
  /** The Playable Character of HD 3D, picked on the start screen. */
  character: CharacterId;
  /** The last one picked other than DeDee, who takes over while the Rescue story holds her. */
  spare: CharacterId;
}

export function loadSettings(): Settings {
  const settings = {
    touchSensitivity: 100,
    gyro: false,
    gyroSensitivity: 100,
    autoFire: false,
    aimAssist: true,
    sound: true,
    firstPerson: false,
    scopeSensitivity: 100,
    graphics: 'hd' as GraphicsMode,
    graphicsChosen: false,
    character: CHARACTERS[0].id as CharacterId,
    spare: CHARACTERS[0].id as CharacterId,
  };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const inside = (value: unknown, { min, max }: Range) =>
      typeof value === 'number' && value >= min && value <= max ? value : 100;
    settings.touchSensitivity = inside(kept.touchSensitivity, TOUCH);
    settings.gyro = kept.gyro === true;
    settings.gyroSensitivity = inside(kept.gyroSensitivity, GYRO);
    settings.autoFire = kept.autoFire === true;
    settings.aimAssist = kept.aimAssist !== false;
    settings.sound = kept.sound !== false;
    settings.firstPerson = kept.firstPerson === true;
    settings.scopeSensitivity = inside(kept.scopeSensitivity, SCOPE);
    settings.graphicsChosen = kept.graphicsChosen === true;
    settings.graphics = settings.graphicsChosen && kept.graphics === 'classic' ? 'classic' : 'hd';
    settings.character = CHARACTERS.find((c) => c.id === kept.character)?.id ?? settings.character;
    settings.spare = CHARACTERS.find((c) => c.id === kept.spare && c.id !== 'dedee')?.id ?? settings.spare;
  } catch {
    // No storage, or something else under the key: start from the defaults.
  }
  return settings;
}

export function save(settings: Settings) {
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

/** What the Graphics row needs of the HD Pack. */
export interface GraphicsChoice {
  /** The mode drawing now, which `?hd` may set over the kept one. */
  current: GraphicsMode;
  /** Bytes of the whole pack. */
  size: () => Promise<number>;
  /** Bytes kept on the phone, or 0 without a whole download. */
  downloaded: () => Promise<number>;
  download: (progress: (share: number) => void) => Promise<unknown>;
  restart: () => void;
}

/** Classic or HD 3D. Without the pack on the phone, the second button downloads it first. */
function graphicsRow(settings: Settings, choice: GraphicsChoice, keep: () => void): Node {
  let ready = false;
  let busy = false;
  const use = (mode: GraphicsMode) => {
    settings.graphics = mode;
    settings.graphicsChosen = true;
    keep();
    if (mode !== choice.current) choice.restart();
  };
  const classic = el('button', { text: strings.classic, onClick: () => !busy && use('classic') });
  const hd = el('button', {
    text: strings.hd,
    onClick: async () => {
      if (busy) return;
      if (ready || choice.current === 'hd') return use('hd');
      busy = true;
      try {
        await choice.download((share) => (hd.textContent = `${strings.downloading} ${Math.round(share * 100)}%`));
        use('hd');
      } catch (error) {
        console.error(error);
        hd.textContent = strings.downloadFailed;
      } finally {
        busy = false;
      }
    },
  });
  for (const [button, mode] of [
    [classic, 'classic'],
    [hd, 'hd'],
  ] as const) {
    button.classList.toggle('chosen', choice.current === mode);
    button.setAttribute('aria-pressed', String(choice.current === mode));
  }
  // The size is asked for only once the Settings Screen shows the row, so Classic downloads nothing extra.
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    seen.disconnect();
    void choice.size().then(
      (bytes) => {
        if (!busy && !ready) hd.textContent = `${strings.downloadHd} (${(bytes / 1e6).toFixed(1)} MB)`;
      },
      () => {},
    );
  });
  void (async () => {
    ready = (await choice.downloaded()) > 0;
    if (ready || choice.current === 'hd') return;
    hd.textContent = strings.downloadHd;
    seen.observe(hd);
  })().catch(() => {});
  return el(
    'div',
    { class: 'graphics' },
    el('div', { class: 'setting' }, el('span', { text: strings.graphics }), classic, hd),
    el('p', { class: 'hint', text: strings.restarts }),
  );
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
  graphics?: GraphicsChoice,
): Node[] {
  const keep = () => {
    save(settings);
    changed();
  };
  const flag = (name: string, key: 'autoFire' | 'aimAssist' | 'sound' | 'firstPerson') =>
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
    ...(graphics ? [graphicsRow(settings, graphics, keep)] : []),
    flag(strings.firstPerson, 'firstPerson'),
    scope.row,
    flag(strings.autoFire, 'autoFire'),
    flag(strings.aimAssist, 'aimAssist'),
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
