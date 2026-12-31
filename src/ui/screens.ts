import { CHARACTERS, type CharacterId } from '../render/characters';
import type { GraphicsMode } from '../render/graphics-mode';
import type { Difficulty } from '../sim/weapons';
import threeLicense from '../../node_modules/three/LICENSE?raw';
import workboxLicense from '../../node_modules/workbox-window/LICENSE?raw';
import { el, press } from './dom';
import { enterFullscreen } from './fullscreen';
import { ICON } from './icons';
import { strings } from './strings';

export type Story = 'outpost' | 'rescue';
/** What a start button begins: a battle or a story at a difficulty, or walking without one. */
export type Mode = Difficulty | 'walk' | `${Story}-${Difficulty}`;

export const storyOf = (mode: Mode): Story | null =>
  mode.startsWith('outpost-') ? 'outpost' : mode.startsWith('rescue-') ? 'rescue' : null;
/** Who the Rescue story holds captive. */
export const CAPTIVE_ID: CharacterId = 'dedee';
export const difficultyOf = (mode: Exclude<Mode, 'walk'>): Difficulty =>
  mode.slice(mode.indexOf('-') + 1) as Difficulty;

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

/** How a story ended. */
export interface MissionResult {
  won: boolean;
  seconds: number;
  kills: number;
  revives: number;
  difficulty: Difficulty;
  /** DeDee's health, in the Rescue story. */
  vip?: number;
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
  /** Holds DeDee back while the Rescue tab is picked; set once there are characters to choose. */
  let holdCaptive: (held: boolean) => void = () => {};
  let markCharacter: (id: CharacterId) => void = () => {};
  /** `spare` is who takes over should DeDee be chosen when the Rescue tab is picked. */
  const showCharacters = (current: CharacterId, choose: (id: CharacterId) => void, spare: () => CharacterId) => {
    const buttons = CHARACTERS.map(({ id, name }) => {
      const portrait = el('img');
      portrait.src = `${import.meta.env.BASE_URL}portraits/${id}.webp`;
      portrait.alt = '';
      const thumb = el('span', { class: 'thumb' }, portrait, el('i', { class: 'dot' }));
      const button = el('button', { onClick: () => pick(id) }, thumb, el('span', { text: name }));
      return [id, button] as const;
    });
    let chosen = current;
    const mark = (next: CharacterId) => {
      chosen = next;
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
    markCharacter = mark;
    const captive = buttons.find(([id]) => id === CAPTIVE_ID)?.[1];
    const tag = el('em', { class: 'captive-tag', text: strings.captive });
    holdCaptive = (held) => {
      if (!captive) return;
      captive.disabled = held;
      captive.setAttribute('aria-disabled', String(held));
      if (held) captive.querySelector('.thumb')!.append(tag);
      else tag.remove();
      if (held && chosen === CAPTIVE_ID) {
        pick(spare());
        notify(`${strings.captiveSwitch} ${CHARACTERS.find((c) => c.id === chosen)!.name}`, 4000);
      }
    };
    holdCaptive(tab === 'rescue');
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
  type Pick = Difficulty | 'walk';
  const MODES: [Pick, string][] = [
    ['easy', strings.easy],
    ['normal', strings.normal],
    ['hard', strings.hard],
    ['walk', strings.freeWalk],
  ];
  type Tab = 'battle' | Story;
  const TABS: [Tab, string][] = [
    ['battle', strings.battle],
    ['outpost', strings.outpost],
    ['rescue', strings.rescue],
  ];
  /** The tab and the mode under it: what Play starts. */
  let tab: Tab = 'battle';
  let picked: Pick = 'normal';
  const chosenMode = (): Mode => (tab === 'battle' ? picked : (`${tab}-${picked}` as Mode));
  const modeButtons = MODES.map(([name, label]) =>
    el('button', { text: label, onClick: () => pickMode(name) }),
  );
  const pickMode = (name: Pick) => {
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
    { class: 'lobby-go', onClick: () => actions.start(chosenMode()) },
    el('span', { text: strings.play }),
    chevron,
  );
  const tabButtons = TABS.map(([name, label]) => {
    const button = el('button', { text: label, onClick: () => pickTab(name) });
    button.setAttribute('role', 'tab');
    return button;
  });
  const pickTab = (name: Tab) => {
    tab = name;
    TABS.forEach(([t], i) => tabButtons[i].setAttribute('aria-selected', String(t === name)));
    // Stories are fought, so Free Walk is for Battle alone.
    const story = name !== 'battle';
    if (story && picked === 'walk') pickMode('normal');
    modeButtons[MODES.findIndex(([m]) => m === 'walk')].hidden = story;
    modes.classList.toggle('story', story);
    holdCaptive(name === 'rescue');
  };
  pickTab(tab);
  const tabs = el('div', { class: 'lobby-tabs' }, ...tabButtons);
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', strings.story);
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

  // Full screen from the lobby, where the browser can; an installed app fills the screen already.
  const installed = window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)');
  const fullscreen = icon(
    'lobby-icon',
    ICON.fullscreen,
    strings.fullscreen,
    // Leaving can be refused, say once the page is already out of full screen.
    () => void (document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : enterFullscreen()),
  );
  const showFullscreen = () => {
    const on = !!document.fullscreenElement;
    fullscreen.hidden = !document.fullscreenEnabled || (!on && installed.matches);
    fullscreen.innerHTML = on ? ICON.exitFullscreen : ICON.fullscreen;
    fullscreen.setAttribute('aria-label', on ? strings.exitFullscreen : strings.fullscreen);
  };
  document.addEventListener('fullscreenchange', showFullscreen);
  showFullscreen();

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
          fullscreen,
          icon('lobby-icon', ICON.settings, strings.settings, () => open(settingsScreen)),
          icon('lobby-icon', ICON.info, strings.credits, () => open(creditsScreen)),
        ),
        el('div', { class: 'lobby-operators' }, operatorLabel, characters),
        el('div', { class: 'lobby-play' }, tabs, modes, playButton),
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
  const heading = el('h2', { text: strings.down });
  let again: Mode = 'normal';
  const over = screen(
    heading,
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
  root.append(offlineReady, pauseButton, gear, loading, start, pause, over, settingsScreen, creditsScreen);

  /** A short message over the screen, gone after `ms`. */
  function notify(message: string, ms = 8000) {
    const notice = el('div', { class: 'notice', text: message });
    root.append(notice);
    setTimeout(() => notice.remove(), ms);
  }

  return {
    showCharacters,
    /** Marks who plays, when the choice was made away from Character Select. */
    markCharacter: (id: CharacterId) => markCharacter(id),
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
    showNotice: notify,
    showStart() {
      loading.hidden = pause.hidden = over.hidden = settingsScreen.hidden = creditsScreen.hidden = true;
      pauseButton.hidden = gear.hidden = true;
      start.hidden = false;
    },
    showMission(mode: Mode, { won, seconds, kills, revives, difficulty, vip }: MissionResult) {
      again = mode;
      pauseButton.hidden = gear.hidden = true;
      const victory = storyOf(mode) === 'rescue' ? strings.rescued : strings.captured;
      heading.textContent = won ? victory : strings.missionFailed;
      over.classList.toggle('won', won);
      const whole = Math.floor(seconds);
      result.textContent = [
        `${strings.time} ${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`,
        `${strings.kills} ${kills} · ${strings.revives} ${revives}`,
        ...(vip === undefined ? [] : [`${strings.dedeeHealth} ${Math.ceil(vip)}`]),
        `${strings.difficulty} ${strings[difficulty]}`,
      ].join('\n');
      over.hidden = false;
    },
    showOver(mode: Mode, { wave, score, kills, best }: Result) {
      again = mode;
      pauseButton.hidden = gear.hidden = true;
      heading.textContent = strings.down;
      over.classList.remove('won');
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
      offline = true;
      showStatus();
      // The Home Lobby's status says so itself, and play stays clear of it: only the Bench has a badge.
      if (!actions.bench) return;
      offlineReady.textContent = strings.offlineReady;
      offlineReady.hidden = false;
    },
  };
}

export function showError(root: HTMLElement, message: string) {
  root.append(
    el('section', { class: 'screen' }, el('h2', { text: strings.title }), el('p', { text: message })),
  );
}
