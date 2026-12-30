import { CHARACTERS, type CharacterId } from '../render/characters';
import type { GraphicsMode } from '../render/graphics-mode';
import threeLicense from '../../node_modules/three/LICENSE?raw';
import workboxLicense from '../../node_modules/workbox-window/LICENSE?raw';
import { press } from './combat-hud';
import { el } from './dom';
import { ICON } from './icons';
import { strings } from './strings';

/** What a start button begins: a battle at a difficulty, or walking without one. */
export type Mode = 'easy' | 'normal' | 'hard' | 'walk';

export interface ScreenActions {
  start: (mode: Mode) => void;
  resume: () => void;
  pause: () => void;
  /** Ends the battle or walk and goes back to the start screen. */
  menu: () => void;
  settings: Node[];
  /** Called when the Settings or Credits Screen opens over another screen, and when it closes. */
  coverChanged: () => void;
  /** Opens the button layout editor, then calls `done`; only on touch screens. */
  customize?: (done: () => void) => void;
  /** The Bench Walk has one Tap to Start and nothing else to choose. */
  bench?: boolean;
}

export interface Result {
  wave: number;
  score: number;
  kills: number;
  best: number;
}

/** Loading, Start, Pause, Settings, Credits and Game Over Screens, Update Prompt, Offline Ready badge. */
export function createScreens(root: HTMLElement, actions: ScreenActions) {
  let update: (() => void) | undefined;
  /** Where Back on the Settings or Credits Screen returns to. */
  let returnTo: HTMLElement;

  const open = (next: HTMLElement) => {
    returnTo = start.hidden ? pause : start;
    returnTo.hidden = true;
    next.hidden = false;
    actions.coverChanged();
  };
  const backButton = (from: () => HTMLElement) =>
    el('button', {
      text: strings.back,
      onClick: () => {
        from().hidden = true;
        returnTo.hidden = false;
        actions.coverChanged();
      },
    });
  const row = (...children: Node[]) => el('div', { class: 'row' }, ...children);
  const menu = () =>
    row(
      el('button', { text: strings.settings, onClick: () => open(settingsScreen) }),
      el('button', { text: strings.credits, onClick: () => open(creditsScreen) }),
    );
  const updateButton = () =>
    el(
      'div',
      { class: 'update' },
      el('span', { text: strings.updateReady }),
      el('button', { text: strings.update, onClick: () => update?.() }),
    );
  const screen = (...children: Node[]) => {
    const node = el('section', { class: 'screen' }, ...children);
    node.hidden = true;
    return node;
  };

  /** Character Select, filled once HD 3D can draw the characters. */
  const characters = el('div', { class: 'characters' });
  const operatorLabel = el('p', { class: 'lobby-label', text: strings.selectOperator });
  operatorLabel.hidden = characters.hidden = true;
  const showCharacters = (current: CharacterId, choose: (id: CharacterId) => void) => {
    const buttons = CHARACTERS.map(({ id, name }) => {
      const portrait = el('img');
      portrait.src = `${import.meta.env.BASE_URL}portraits/${id}.webp`;
      portrait.alt = '';
      const thumb = el('span', { class: 'thumb' }, portrait, el('i', { class: 'dot' }));
      const button = el('button', { onClick: () => pick(id) }, thumb, el('span', { text: name }));
      return [id, button] as const;
    });
    const mark = (chosen: CharacterId) => {
      for (const [id, button] of buttons) {
        button.classList.toggle('chosen', id === chosen);
        button.setAttribute('aria-pressed', String(id === chosen));
      }
    };
    const pick = (id: CharacterId) => {
      mark(id);
      choose(id);
    };
    mark(current);
    characters.setAttribute('role', 'group');
    characters.setAttribute('aria-label', strings.character);
    characters.replaceChildren(...buttons.map(([, button]) => button));
    operatorLabel.hidden = characters.hidden = false;
  };

  const startUpdate = updateButton();
  const pauseUpdate = updateButton();
  startUpdate.hidden = pauseUpdate.hidden = true;

  const loadingText = el('p', { text: strings.loading });
  const bar = el('progress');
  bar.max = 1;
  bar.hidden = true;
  const emblem = el('img', { class: 'emblem' });
  emblem.src = `${import.meta.env.BASE_URL}icons/icon-192.png`;
  emblem.alt = '';
  const loading = screen(emblem, el('h1', { text: strings.title }), loadingText, bar);
  // Home Lobby: a clear view of the live street, with the choices in the four corners.
  const icon = (className: string, svg: string, label: string, act: () => void) => {
    const button = el('button', { class: className, onClick: act });
    button.innerHTML = svg;
    button.setAttribute('aria-label', label);
    return button;
  };
  const MODES: [Mode, string][] = [
    ['easy', strings.easy],
    ['normal', strings.normal],
    ['hard', strings.hard],
    ['walk', strings.freeWalk],
  ];
  /** The mode Play starts. */
  let picked: Mode = 'normal';
  const modeButtons = MODES.map(([name, label]) =>
    el('button', { text: label, onClick: () => pickMode(name) }),
  );
  const pickMode = (name: Mode) => {
    picked = name;
    MODES.forEach(([m], i) => modeButtons[i].setAttribute('aria-pressed', String(m === name)));
  };
  pickMode(picked);
  const modes = el('div', { class: 'lobby-modes' }, ...modeButtons);
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', strings.mode);
  const chevron = el('span', { class: 'chevron' });
  chevron.innerHTML = ICON.chevron;
  const playButton = el(
    'button',
    { class: 'lobby-go', onClick: () => actions.start(picked) },
    el('span', { text: strings.play }),
    chevron,
  );
  const status = el('span');
  const pill = el('div', { class: 'lobby-status' }, el('i'), status);
  let graphics: GraphicsMode = 'classic';
  let offline = false;
  const showStatus = () => {
    pill.classList.toggle('classic', graphics === 'classic');
    const name = graphics === 'hd' ? strings.hd : strings.classic;
    status.textContent = offline ? `${name} · ${strings.offlineReady}` : name;
  };
  showStatus();

  const start = actions.bench
    ? screen(
        el('h1', { text: strings.title }),
        el('button', { class: 'primary', text: strings.start, onClick: () => actions.start('walk') }),
        menu(),
        startUpdate,
      )
    : screen(
        el('header', { class: 'lobby-brand' }, el('h1', { text: strings.title })),
        el(
          'div',
          { class: 'lobby-corner' },
          pill,
          icon('lobby-icon', ICON.settings, strings.settings, () => open(settingsScreen)),
          icon('lobby-icon', ICON.info, strings.credits, () => open(creditsScreen)),
        ),
        el('div', { class: 'lobby-operators' }, operatorLabel, characters),
        el('div', { class: 'lobby-play' }, modes, playButton),
        startUpdate,
      );
  if (!actions.bench) start.classList.add('lobby');
  const resume = el('button', { class: 'primary', text: strings.resume, onClick: actions.resume });
  const notice = el('p', { text: strings.restoring });
  notice.hidden = true;
  const quit = el('button', { text: strings.menu, onClick: actions.menu });
  quit.hidden = !!actions.bench;
  const pause = screen(el('h2', { text: strings.paused }), notice, resume, quit, menu(), pauseUpdate);
  const result = el('p', { class: 'result' });
  let again: Mode = 'normal';
  const over = screen(
    el('h2', { text: strings.down }),
    result,
    el('button', { class: 'primary', text: strings.playAgain, onClick: () => actions.start(again) }),
    el('button', { text: strings.menu, onClick: actions.menu }),
  );
  const creditsScreen = screen(
    el(
      'div',
      { class: 'scroll' },
      el('h2', { text: strings.credits }),
      el('p', { text: strings.attribution }),
      el('h3', { text: strings.software }),
      el('pre', { text: `three.js\n${threeLicense}\nWorkbox\n${workboxLicense}` }),
      el('p', { text: `${strings.build} ${__APP_COMMIT__}` }),
    ),
    backButton(() => creditsScreen),
  );
  const customize = el('button', {
    text: strings.customize,
    onClick: () => {
      settingsScreen.hidden = true;
      actions.customize?.(() => (settingsScreen.hidden = false));
    },
  });
  customize.hidden = !actions.customize;
  const settingsScreen = screen(
    el('h2', { text: strings.settings }),
    customize,
    ...actions.settings,
    backButton(() => settingsScreen),
  );
  settingsScreen.classList.add('settings');

  const pauseButton = press('pause-button', 'II', actions.pause);
  pauseButton.setAttribute('aria-label', strings.pause);
  // Settings within reach while playing: it pauses and opens them.
  const gear = press('pause-button gear-button', '⚙\uFE0E', () => {
    actions.pause();
    open(settingsScreen);
  });
  gear.setAttribute('aria-label', strings.settings);
  const offlineReady = el('div', { class: 'offline-ready' });
  pauseButton.hidden = gear.hidden = offlineReady.hidden = true;
  /** The Home Lobby's status shows Offline Ready itself, so the badge says nothing there. */
  const badge = () => {
    const shown = offline && (actions.bench || start.hidden);
    offlineReady.hidden = !shown;
    offlineReady.textContent = shown ? strings.offlineReady : '';
  };

  root.append(offlineReady, pauseButton, gear, loading, start, pause, over, settingsScreen, creditsScreen);

  return {
    showCharacters,
    /** Whether the start screen is out of sight, as under the Settings or Credits Screen. */
    lobbyCovered: () => start.hidden,
    /** The Graphics Mode drawing, for the Home Lobby's status. */
    showGraphics(mode: GraphicsMode) {
      graphics = mode;
      showStatus();
    },
    /** With `share`, from 0 to 1, a progress bar under the message. */
    showLoading(message: string = strings.loading, share?: number) {
      loadingText.textContent = message;
      bar.hidden = share === undefined;
      bar.value = share ?? 0;
      loading.hidden = false;
    },
    /** A short message over the start screen, gone after a while. */
    showNotice(message: string) {
      const notice = el('div', { class: 'notice', text: message });
      root.append(notice);
      setTimeout(() => notice.remove(), 8000);
    },
    showStart() {
      loading.hidden = pause.hidden = over.hidden = settingsScreen.hidden = creditsScreen.hidden = true;
      pauseButton.hidden = gear.hidden = true;
      start.hidden = false;
      badge();
    },
    showOver(mode: Mode, { wave, score, kills, best }: Result) {
      again = mode;
      pauseButton.hidden = gear.hidden = true;
      result.textContent = [
        `${strings.reached} ${wave} · ${strings.kills} ${kills}`,
        `${strings.score} ${score}`,
        score > 0 && score >= best ? strings.newBest : `${strings.best} ${best}`,
      ].join('\n');
      over.hidden = false;
    },
    showFailure(message: string) {
      loading.hidden = true;
      showError(root, message);
    },
    showPlaying() {
      start.hidden = pause.hidden = over.hidden = settingsScreen.hidden = creditsScreen.hidden = true;
      pauseButton.hidden = gear.hidden = false;
      badge();
    },
    showPause() {
      pauseButton.hidden = gear.hidden = true;
      if (settingsScreen.hidden && creditsScreen.hidden) pause.hidden = false;
    },
    /** Play is over for good, as after the Bench Walk: nothing left to pause. */
    showFinished() {
      pauseButton.hidden = gear.hidden = true;
    },
    showContextLost(lost: boolean) {
      notice.hidden = !lost;
      resume.disabled = lost;
    },
    showUpdate(apply: () => void) {
      update = apply;
      startUpdate.hidden = pauseUpdate.hidden = false;
    },
    showOfflineReady() {
      offline = true;
      showStatus();
      badge();
    },
  };
}

export function showError(root: HTMLElement, message: string) {
  root.append(
    el('section', { class: 'screen' }, el('h2', { text: strings.title }), el('p', { text: message })),
  );
}
