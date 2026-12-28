import threeLicense from '../../node_modules/three/LICENSE?raw';
import workboxLicense from '../../node_modules/workbox-window/LICENSE?raw';
import { el } from './dom';
import type { GyroSetting } from './gyro-setting';
import { strings } from './strings';

export interface ScreenActions {
  start: () => void;
  resume: () => void;
  pause: () => void;
  /** Present on phones and tablets only. */
  gyro?: GyroSetting;
}

/** Loading, Tap to Start, Pause, Credits Screen, Update Prompt and the Offline Ready badge. */
export function createScreens(root: HTMLElement, actions: ScreenActions) {
  let update: (() => void) | undefined;
  let creditsReturn: HTMLElement;

  const credits = () => {
    creditsReturn = start.hidden ? pause : start;
    creditsReturn.hidden = true;
    creditsScreen.hidden = false;
  };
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

  const gyroButtons: HTMLButtonElement[] = [];
  const gyroButton = () => {
    const { gyro } = actions;
    if (!gyro) return [];
    const button = el('button', {
      text: gyro.label(),
      onClick: () =>
        void gyro.next().then(() => gyroButtons.forEach((each) => (each.textContent = gyro.label()))),
    });
    gyroButtons.push(button);
    return [button];
  };

  const startUpdate = updateButton();
  const pauseUpdate = updateButton();
  startUpdate.hidden = pauseUpdate.hidden = true;

  const loading = screen(el('h1', { text: strings.title }), el('p', { text: strings.loading }));
  const start = screen(
    el('h1', { text: strings.title }),
    el('p', { text: strings.tagline }),
    el('button', { class: 'primary', text: strings.start, onClick: actions.start }),
    ...gyroButton(),
    el('button', { text: strings.credits, onClick: credits }),
    startUpdate,
  );
  const resume = el('button', { class: 'primary', text: strings.resume, onClick: actions.resume });
  const notice = el('p', { text: strings.restoring });
  notice.hidden = true;
  const pause = screen(
    el('h2', { text: strings.paused }),
    notice,
    resume,
    ...gyroButton(),
    el('button', { text: strings.credits, onClick: credits }),
    pauseUpdate,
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
    el('button', {
      text: strings.back,
      onClick: () => {
        creditsScreen.hidden = true;
        creditsReturn.hidden = false;
      },
    }),
  );

  const pauseButton = el('button', { class: 'pause-button', text: 'II', onClick: actions.pause });
  pauseButton.setAttribute('aria-label', strings.pause);
  const offlineReady = el('div', { class: 'offline-ready', text: strings.offlineReady });
  pauseButton.hidden = offlineReady.hidden = true;

  root.append(offlineReady, pauseButton, loading, start, pause, creditsScreen);

  return {
    showLoading() {
      loading.hidden = false;
    },
    showStart() {
      loading.hidden = true;
      start.hidden = false;
    },
    showFailure(message: string) {
      loading.hidden = true;
      showError(root, message);
    },
    showPlaying() {
      start.hidden = pause.hidden = creditsScreen.hidden = true;
      pauseButton.hidden = false;
    },
    showPause() {
      pauseButton.hidden = true;
      if (creditsScreen.hidden) pause.hidden = false;
    },
    /** Play is over for good, as after the Bench Walk: nothing left to pause. */
    showFinished() {
      pauseButton.hidden = true;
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
