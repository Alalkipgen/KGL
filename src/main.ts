import './style.css';
import { loadCity } from './render/city';
import { createLoop } from './render/loop';
import { POSES, isPoseName } from './render/poses';
import { createView, type View } from './render/view';
import { installTestHooks } from './test-hooks';
import { createBackGuard } from './ui/back-guard';
import { collectErrors, showDebugHud } from './ui/debug-hud';
import { el } from './ui/dom';
import { FrameStats } from './ui/frame-stats';
import { enterFullscreen } from './ui/fullscreen';
import { createLookProbe } from './ui/look-probe';
import { createScreens, showError } from './ui/screens';
import { startServiceWorker } from './ui/service-worker';
import { strings } from './ui/strings';
import { loadWorldPack } from './world/load';
import type { WorldData } from './world/world-pack';

/** Until Walk Controls arrive the camera looks around from a Spawn Point, in radians per second. */
const LOOK_AROUND = 0.14;

const errors = collectErrors();
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const root = document.querySelector<HTMLElement>('#ui')!;
root.append(el('div', { class: 'rotate', text: strings.rotate }));

let view: View | undefined;
try {
  view = createView(canvas);
} catch (error) {
  console.error(error);
  showError(root, strings.noWebgl);
}
if (view) run(view);

function run(view: View) {
  const params = new URLSearchParams(location.search);
  const pose = params.get('pose');
  const frames = new FrameStats();
  const loop = createLoop((elapsed) => {
    if (elapsed) frames.add(elapsed);
    // `?pose=<name>` holds one of the CI Poses still.
    if (!isPoseName(pose)) view.turn((Math.min(elapsed, 100) / 1000) * LOOK_AROUND);
    view.render();
  });
  let playing = false;
  let contextLost = false;

  const play = () => {
    if (contextLost) return;
    void enterFullscreen();
    guard.arm();
    playing = true;
    screens.showPlaying();
    loop.start();
  };
  const pause = () => {
    if (!playing) return;
    playing = false;
    loop.stop();
    screens.showPause();
  };

  const guard = createBackGuard(pause);
  const screens = createScreens(root, { start: play, resume: play, pause });

  document.addEventListener('keydown', (event) => event.key === 'Escape' && pause());
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  // In a browser tab the back gesture first leaves fullscreen without touching history.
  document.addEventListener('fullscreenchange', () => !document.fullscreenElement && pause());
  document.addEventListener('contextmenu', (event) => event.preventDefault());

  view.onContextChange(
    () => {
      contextLost = true;
      pause();
      screens.showContextLost(true);
    },
    () => {
      contextLost = false;
      screens.showContextLost(false);
      view.render();
    },
  );

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      view.resize();
      view.render();
    }, 150);
  });

  view.resize();
  view.render();
  screens.showLoading();
  let world: WorldData | undefined;
  let look: (() => string) | undefined;
  if (params.has('debug')) {
    showDebugHud(root, {
      frames,
      drawn: view.stats,
      gpu: view.gpu,
      errors,
      world: () => world,
      look: () => look?.(),
    });
  }
  startServiceWorker({
    onUpdate: screens.showUpdate,
    onOfflineReady: screens.showOfflineReady,
  });
  const base = import.meta.env.BASE_URL;
  Promise.all([loadWorldPack(base), loadCity(base)]).then(
    ([loaded, city]) => {
      world = loaded;
      look = createLookProbe(loaded, view.aim);
      view.setCity(city);
      view.setPose(POSES[isPoseName(pose) ? pose : 'spawn']);
      view.render();
      screens.showStart();
      installTestHooks(view, loaded);
    },
    (error: unknown) => {
      console.error(error);
      screens.showFailure(strings.mapFailed);
    },
  );
}
