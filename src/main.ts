import './style.css';
import { CHUNKS_PER_SIDE, chunkOf } from './geo/areas';
import { xzToLonLat } from './geo/projection';
import { createControls } from './input/controls';
import { askMotion } from './input/gyro';
import { loadCity } from './render/city';
import { createLoop } from './render/loop';
import { POSES, isPoseName } from './render/poses';
import { createView, type View } from './render/view';
import { clearIntent, createIntent } from './sim/intent';
import { createAutoWalk, planRoute } from './sim/route';
import { createSim, type Sim } from './sim/sim-loop';
import { installTestHooks } from './test-hooks';
import { createBackGuard } from './ui/back-guard';
import { createBench } from './ui/bench';
import { collectErrors, showDebugHud } from './ui/debug-hud';
import { el } from './ui/dom';
import { FrameStats } from './ui/frame-stats';
import { enterFullscreen } from './ui/fullscreen';
import { createLookProbe } from './ui/look-probe';
import { createScreens, showError } from './ui/screens';
import { startServiceWorker } from './ui/service-worker';
import { loadSettings, settingsRows } from './ui/settings';
import { strings } from './ui/strings';
import { loadWorldPack } from './world/load';
import type { WorldData } from './world/world-pack';
import { createWorldQuery } from './world/world-query';

const BENCH_SECONDS = 90;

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
  const poseName = params.get('pose');
  // `?pose=<name>` holds the camera on a CI Pose.
  const held = isPoseName(poseName) ? POSES[poseName] : undefined;
  const frames = new FrameStats();
  const intent = createIntent();
  let sim: Sim | undefined;
  let bench: ReturnType<typeof createBench> | undefined;
  let autoWalk: ReturnType<typeof createAutoWalk> | undefined;

  const loop = createLoop((elapsed) => {
    if (elapsed) frames.add(elapsed);
    if (!sim) return;
    if (bench) {
      const phase = bench.frame(elapsed);
      if (phase === 'done') return finishBench();
      if (phase === 'walking') autoWalk?.(sim.player, elapsed / 1000, intent);
      else clearIntent(intent);
    } else {
      controls.read(intent);
    }
    const eye = sim.advance(elapsed / 1000, intent);
    if (!held) view.setPose(eye);
    view.render();
    bench?.drawn(view.drawn().calls, view.drawn().triangles);
  });
  let playing = false;
  let contextLost = false;

  const play = () => {
    if (contextLost) return;
    if (settings.gyro) void askMotion();
    void enterFullscreen();
    guard.arm();
    playing = true;
    screens.showPlaying();
    if (bench) bench.start();
    else controls.enable(true);
    loop.start();
  };
  const stop = () => {
    playing = false;
    loop.stop();
    controls.enable(false);
  };
  const pause = () => {
    if (!playing) return;
    stop();
    screens.showPause();
  };
  const finishBench = () => {
    stop();
    screens.showFinished();
    bench?.finish();
  };

  const guard = createBackGuard(pause);
  const controls = createControls(canvas, root, pause);
  const settings = loadSettings();
  const applySettings = () => {
    controls.setTouch(settings.touchSensitivity / 100);
    controls.setGyro(settings.gyro ? settings.gyroSensitivity / 100 : 0);
  };
  applySettings();
  // Settings are for touch screens; the Gyroscope rows also need a motion sensor to ask.
  const ask = 'DeviceMotionEvent' in window ? askMotion : undefined;
  const screens = createScreens(root, {
    start: play,
    resume: play,
    pause,
    settings: matchMedia('(pointer: coarse)').matches
      ? settingsRows(settings, applySettings, ask)
      : undefined,
  });

  document.addEventListener('keydown', (event) => event.key === 'Escape' && pause());
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  // In a browser tab the back gesture first leaves fullscreen without touching history.
  document.addEventListener('fullscreenchange', () => !document.fullscreenElement && pause());
  document.addEventListener('contextmenu', (event) => event.preventDefault());

  view.onContextChange(
    () => {
      contextLost = true;
      bench?.contextLost();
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
    const sight = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
    showDebugHud(root, {
      frames,
      drawn: view.stats,
      gpu: view.gpu,
      errors,
      world: () => world,
      at: () => {
        if (!world) return;
        const { x, z } = view.aim(sight);
        const [lon, lat] = xzToLonLat(x, z);
        const chunk = chunkOf(x, z);
        const name = `${chunk % CHUNKS_PER_SIDE}-${Math.floor(chunk / CHUNKS_PER_SIDE)}`;
        return `at ${lat.toFixed(5)}, ${lon.toFixed(5)} · chunk ${name}`;
      },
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
      // Play starts at the Spawn Point beside Tamu Market.
      const away = (s: { x: number; z: number }) => Math.hypot(s.x - POSES.spawn.x, s.z - POSES.spawn.z);
      const start = loaded.spawns.reduce((best, spawn) => (away(spawn) < away(best) ? spawn : best));
      const query = createWorldQuery(loaded);
      sim = createSim(query, { x: start.x, z: start.z, yaw: start.heading });
      view.setPose(held ?? sim.eye());
      view.render();
      if (params.has('bench')) {
        // Only the tests may shorten the Bench Walk.
        const short = params.has('e2e') ? Number(params.get('benchSeconds')) : 0;
        autoWalk = createAutoWalk(loaded.roads, planRoute(loaded.roads, start.node));
        bench = createBench(root, short || BENCH_SECONDS, {
          gpu: view.gpu,
          errors,
          loadMs: performance.now(),
          renderSize: () => [view.stats().width, view.stats().height],
        });
      }
      screens.showStart();
      installTestHooks(view, loaded, {
        player: sim.player,
        step: (steps) => {
          controls.read(intent);
          view.setPose(sim!.run(steps, intent));
          view.render();
        },
      });
    },
    (error: unknown) => {
      console.error(error);
      screens.showFailure(strings.mapFailed);
    },
  );
}
