import { CHARACTERS, type CharacterId } from '../render/characters';
import threeLicense from '../../node_modules/three/LICENSE?raw';
import workboxLicense from '../../node_modules/workbox-window/LICENSE?raw';
import { press } from './combat-hud';
import { el } from './dom';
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
  };
  const backButton = (from: () => HTMLElement) =>
    el('button', {
      text: strings.back,
      onClick: () => {
        from().hidden = true;
        returnTo.hidden = false;
      },
    });
  const row = (...children: Node[]) => el('div', { class: 'row' }, ...children);
  const menu = () =>
    row(
      el('button', { text: strings.settings, onClick: () => open(settingsScreen) }),
      el('button', { text: strings.credits, onClick: () => open(creditsScreen) }),
    );
  const mode = (name: Mode, label: string, primary = false) =>
    el('button', { class: primary ? 'primary' : '', text: label, onClick: () => actions.start(name) });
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
  characters.hidden = true;
  const showCharacters = (current: CharacterId, choose: (id: CharacterId) => void) => {
    const buttons = CHARACTERS.map(({ id, name }) => {
      const portrait = el('img');
      portrait.src = `${import.meta.env.BASE_URL}portraits/${id}.webp`;
      portrait.alt = '';
      const button = el('button', { onClick: () => pick(id) }, portrait, el('span', { text: name }));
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
    characters.hidden = false;
  };

  const startUpdate = updateButton();
  const pauseUpdate = updateButton();
  startUpdate.hidden = pauseUpdate.hidden = true;

  const loadingText = el('p', { text: strings.loading });
  const bar = el('progress');
  bar.max = 1;
  bar.hidden = true;
  const loading = screen(el('h1', { text: strings.title }), loadingText, bar);
  const start = screen(
    el('h1', { text: strings.title }),
    el('p', { text: strings.tagline }),
    ...(actions.bench
      ? [mode('walk', strings.start, true)]
      : [
          characters,
          el('h3', { text: strings.battle }),
          row(mode('easy', strings.easy), mode('normal', strings.normal, true), mode('hard', strings.hard)),
          mode('walk', strings.freeWalk),
        ]),
    menu(),
    startUpdate,
  );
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
  const offlineReady = el('div', { class: 'offline-ready', text: strings.offlineReady });
  pauseButton.hidden = gear.hidden = offlineReady.hidden = true;

  root.append(offlineReady, pauseButton, gear, loading, start, pause, over, settingsScreen, creditsScreen);

  return {
    showCharacters,
    /** With `share`, from 0 to 1, a progress bar under the message. */
    showLoading(message: string = strings.loading, share?: number) {
      loadingText.textContent = message;
      bar.hidden = share === undefined;
      bar.value = share ?? 0;
      loading.hidden = false;
    },
    /** A short message over the start screen, gone after a while. */
    showNotice(message: string) {
      const notice = el('div', { class: 'offline-ready', text: message });
      root.append(notice);
      setTimeout(() => notice.remove(), 8000);
    },
    showStart() {
      loading.hidden = pause.hidden = over.hidden = settingsScreen.hidden = creditsScreen.hidden = true;
      pauseButton.hidden = gear.hidden = true;
      start.hidden = false;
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
      offlineReady.hidden = false;
    },
  };
}

export function showError(root: HTMLElement, message: string) {
  root.append(
    el('section', { class: 'screen' }, el('h2', { text: strings.title }), el('p', { text: message })),
  );
}
