import './style.css';
import { CHUNKS_PER_SIDE, chunkOf } from './geo/areas';
import { xzToLonLat } from './geo/projection';
import { createControls } from './input/controls';
import { CHARACTERS, type CharacterId } from './render/characters';
import { askMotion } from './input/gyro';
import { loadCity } from './render/city';
import {
  askClassicOnce,
  createHdPack,
  graphicsMode,
  takeClassicOnce,
  type GraphicsMode,
} from './render/graphics-mode';
import { createCombatView } from './render/combat-view';
import { coverGeometry } from './render/cover-shapes';
import { createBlobShadows } from './render/figure';
import type { HdSquad } from './render/hd/squad';
import type { Landmark } from './render/hd/hd';
import { LENS, lobbyAspect, lobbyCamera, lobbyFigure } from './render/lobby';
import { createLoop } from './render/loop';
import { createOutpostScenery, type OutpostScenery } from './render/outpost';
import { createPoliceScenery, type PoliceScenery } from './render/police';
import { createPlayerModel, type PlayerModel } from './render/player';
import type { Swapped } from './render/swap';
import { POSES, isPoseName, type Pose } from './render/poses';
import { createView, type View } from './render/view';
import { createCameraRig, type CameraRig } from './sim/camera-rig';
import { createCombat, seeded, type Combat, MAX_BOTS } from './sim/combat';
import { placeCover, withCover, type Cover } from './sim/cover';
import { EVENT, type CombatEvent } from './sim/events';
import { clearIntent, createIntent } from './sim/intent';
import { createOutpost, outpostCover } from './sim/outpost';
import { createRescue, rescueCover } from './sim/rescue';
import { createAutoWalk, planRoute } from './sim/route';
import { createSim, STEP, type Sim } from './sim/sim-loop';
import { MAX_SQUAD, squadFor } from './sim/squad';
import { WEAPONS } from './sim/weapons';
import { installTestHooks } from './test-hooks';
import { createAudio } from './ui/audio';
import { createBackGuard } from './ui/back-guard';
import { createBench } from './ui/bench';
import { createCombatHud } from './ui/combat-hud';
import { collectErrors, showDebugHud } from './ui/debug-hud';
import { el } from './ui/dom';
import { FrameStats } from './ui/frame-stats';
import { enterFullscreen } from './ui/fullscreen';
import { createLookProbe } from './ui/look-probe';
import { CAPTIVE_ID, createScreens, difficultyOf, showError, storyOf, type Mode } from './ui/screens';
import { startServiceWorker } from './ui/service-worker';
import { keepBest, loadSettings, save, settingsRows } from './ui/settings';
import { strings } from './ui/strings';
import { createWakeLock } from './ui/wake-lock';
import { createDoor, withBoxes } from './world/boxes';
import { PROP } from './world/format';
import { loadWorldPack } from './world/load';
import { CRATES, outpostBoxes, outpostKeeps, outpostTrunks, START, TOWERS, TREES } from './world/tamu-outpost';
import * as police from './world/tamu-police-compound';
import type { WorldData } from './world/world-pack';
import { createWorldQuery } from './world/world-query';

const BENCH_SECONDS = 90;
/** Seconds the fallen view stays before the Game Over Screen. */
const FALL_SECONDS = 1.6;
/** Seconds the HD soldier keeps the rifle raised after a shot. */
const RAISED_SECONDS = 0.9;
/** The story compounds' towers, crates and station house, which HD 3D draws with the owner's models. */
const LANDMARKS: readonly Landmark[] = [
  // The towers change to their lighter copies close by, and those still cast shadows.
  { model: 'Watchtower', records: [...TOWERS, ...police.TOWERS], reach: 220, farFrom: 22, casts: true, farCasts: true },
  { model: 'AmmoCrate', records: CRATES, reach: 60, farFrom: 60, casts: false },
  {
    model: 'TamuPoliceStation',
    records: [{ ...police.toWorld(police.STATION.u, police.STATION.v), turn: police.TURN.front }],
    reach: 300,
    farFrom: 70,
    casts: true,
  },
];
/** The trees round the story compounds, which HD 3D draws as it does the town's. */
const STORY_TREES: readonly Swapped[] = [...TREES, ...police.TREES].map(({ kind, x, z }, i) => ({
  kind: kind === 'shade' ? PROP.shade : PROP.banana,
  x,
  z,
  scale: 1,
  turn: i * 1.7,
  red: 1,
  green: 1,
  variant: 0,
}));

const errors = collectErrors();
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const root = document.querySelector<HTMLElement>('#ui')!;
root.append(el('div', { class: 'rotate', text: strings.rotate }));

const params = new URLSearchParams(location.search);
const settings = loadSettings();
/** HD 3D failed on the last load, so this one draws Classic. */
const hdFailed = takeClassicOnce();
const chosen: GraphicsMode = hdFailed ? 'classic' : graphicsMode(params, settings.graphics);

let view: View | undefined;
try {
  // Only Classic draws straight onto the canvas, so only Classic needs it multisampled.
  view = createView(canvas, chosen === 'classic');
} catch (error) {
  console.error(error);
  showError(root, strings.noWebgl);
}
if (view) run(view);

function run(view: View) {
  const poseName = params.get('pose');
  // `?pose=<name>` holds the camera on a CI Pose.
  const held = isPoseName(poseName) ? POSES[poseName] : undefined;
  const frames = new FrameStats();
  const intent = createIntent();
  let sim: Sim | undefined;
  let bench: ReturnType<typeof createBench> | undefined;
  let autoWalk: ReturnType<typeof createAutoWalk> | undefined;
  let combat: Combat | undefined;
  let scenery: OutpostScenery | undefined;
  let station: PoliceScenery | undefined;
  /** Opens or shuts the lockup's cell door to people. */
  let openCell: (open: boolean) => void = () => {};
  /** Landmarks HD 3D has no model for, so the scenery draws stand-ins. */
  let missing = new Set(LANDMARKS.map(({ model }) => model));
  let origin = { x: 0, z: 0, yaw: 0 };
  let mode: Mode = 'walk';
  let fallen = 0;
  // Soft shadows under the player and the Bots, one instanced mesh for all.
  const shadows = createBlobShadows(MAX_BOTS + 1 + MAX_SQUAD);
  const combatView = createCombatView(shadows);
  let hdSquad: HdSquad | undefined;
  let figure: PlayerModel = createPlayerModel(shadows);
  let raised = 0;
  /** A shot since the last frame, for the figure's recoil. */
  let fired = false;
  let graphics: GraphicsMode = 'classic';
  const audio = createAudio();
  const awake = createWakeLock();
  let rig: CameraRig | undefined;
  // prettier-ignore
  const body = { x: 0, z: 0, yaw: 0, eye: 0, lean: 0, weapon: 0, unarmed: false, down: false, pitch: 0, aim: false, fired: false };
  const stance = { scoped: false, prone: false, sprint: false, firing: false };
  const eyeLook = { held: false, turn: 0, tilt: 0 };

  /**
   * Points the camera from behind the player or through the eyes, draws the player when behind, and
   * returns the camera. A held CI Pose stays put, with no figure in it.
   */
  const frameCamera = (seconds: number, eye: ReturnType<Sim['eye']>): Pose => {
    if (held || !rig || !combat) {
      figure.hide();
      return held ?? eye;
    }
    const { state } = combat;
    const moving = intent.forward !== 0 || intent.right !== 0;
    stance.scoped = state.scoped;
    stance.prone = state.prone;
    stance.sprint = intent.sprint && moving && !state.crouched && !state.prone;
    // Held Fire, or a shot just gone off.
    stance.firing = intent.fire || raised > RAISED_SECONDS - 0.15;
    eyeLook.held = intent.freeLook && state.status !== 'over';
    eyeLook.turn = intent.freeTurn;
    eyeLook.tilt = intent.freeTilt;
    const camera = rig.frame(eye, stance, seconds, eyeLook);
    state.third = rig.third;
    view.setPose(camera);
    if (!rig.third) figure.hide();
    else {
      // The figure stands under the body, not the peeking head.
      body.x = eye.x - Math.cos(eye.yaw) * eye.lean;
      body.z = eye.z + Math.sin(eye.yaw) * eye.lean;
      body.yaw = eye.yaw;
      body.eye = eye.y;
      body.lean = eye.lean;
      body.unarmed = state.holstered;
      body.weapon = state.status === 'off' || state.holstered ? -1 : state.weapon;
      body.down = state.status === 'over' && !state.won;
      body.pitch = eye.pitch;
      raised = Math.max(0, raised - seconds);
      body.aim = !state.holstered && (state.scoped || raised > 0);
      body.fired = fired;
      fired = false;
      figure.update(body, seconds);
    }
    return camera;
  };

  // Home Lobby: the player stands before the camera on the live street, idling.
  let home = false;
  let drift = 0;
  const homeFigure = lobbyFigure();
  const homeCamera: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const frameHome = (seconds: number) => {
    const aspect = lobbyAspect(canvas.clientWidth, canvas.clientHeight);
    if (aspect === undefined) return;
    drift += seconds;
    view.setLens(LENS);
    view.setPose(lobbyCamera(aspect, drift, homeCamera));
    figure.update(homeFigure, seconds);
    view.render();
  };
  /** HD 3D's next step of getting ready for a game, taken on the Home Lobby's frames. */
  let warmUp: (() => void) | undefined;
  // The lobby only idles, so half the Frame Cap spares the battery.
  const homeLoop = createLoop((elapsed) => {
    frameHome(elapsed / 1000);
    warmUp?.();
  }, 30);
  /** The player is on the Home Lobby itself: not in play or paused, and no menu over it. */
  const onHomeLobby = () => home && !screens.lobbyCovered();
  /**
   * Runs the lobby live only while it is seen, sparing the battery and the GPU: a menu over it leaves the
   * last frame behind. Back on the lobby, a waiting version is let in.
   */
  const lobbyChanged = () => {
    // Tests draw the lobby only when something changes: software WebGL is too slow to run it live.
    if (onHomeLobby() && !document.hidden && !contextLost && !params.has('e2e')) homeLoop.start();
    else homeLoop.stop();
    updates.homeShown();
  };
  const showHome = () => {
    home = true;
    frameHome(0);
    lobbyChanged();
  };
  const leaveHome = () => {
    if (!home) return;
    home = false;
    lobbyChanged();
    view.setLens(0);
  };
  /** Draws the current view again while nothing is being played. */
  const redraw = () => {
    if (home) return frameHome(0);
    if (sim) frameCamera(0, sim.eye());
    view.render();
  };

  /** One combat event for the figure, the HUD and the speakers. */
  const hear = (event: CombatEvent) => {
    if (!sim) return;
    if (event.type === EVENT.shot) {
      raised = RAISED_SECONDS;
      fired = true;
    }
    hud.event(event);
    audio.event(event, sim.player);
  };

  /** The story compounds' flags, gates and doors, moved on by `seconds`. */
  const animate = (seconds: number) => {
    if (!sim) return;
    const mission = combat?.mission ?? null;
    scenery?.update(mission, sim.player.x, sim.player.z, seconds);
    station?.update(mission, sim.player.x, sim.player.z, seconds);
  };
  /** Who plays now, and takes over next time DeDee is held. */
  const takeCharacter = (id: CharacterId) => {
    settings.character = id;
    if (id !== CAPTIVE_ID) settings.spare = id;
    save(settings);
    hdSquad?.prepare(squadFor(id));
    void chooseFigure?.(id).then(() => {
      if (sim && !playing) redraw();
    });
  };
  let chooseFigure: ((id: CharacterId) => Promise<unknown>) | undefined;

  /** Sound, effects, camera zoom and HUD after the sim has moved on by `seconds`. */
  const show = (seconds: number, eye: ReturnType<Sim['eye']>, camera: Pose) => {
    animate(seconds);
    if (!combat || !sim || combat.state.status === 'off') return;
    // A failed effect or sound costs only itself: the frame goes on and the list is still emptied.
    try {
      combatView.events(combat);
    } catch (error) {
      reportError(error);
    }
    combat.events.drain(hear, reportError);
    const zoom = combatView.update(combat, seconds, eye, camera);
    view.setZoom(zoom);
    controls.setZoom(zoom);
    hud.update(combat, sim.player, seconds, rig);
    const lock = !!combat.mission?.captive && combat.mission.holding;
    controls.setRevive(combat.state.status !== 'over' && (combat.state.revivable >= 0 || lock));
  };

  const loop = createLoop((elapsed) => {
    if (elapsed) frames.add(elapsed);
    if (!sim) return;
    if (bench) {
      const phase = bench.frame(elapsed);
      if (phase === 'done') return finishBench();
      if (phase === 'walking') autoWalk?.(sim.player, elapsed / 1000, intent);
      else clearIntent(intent);
    } else {
      controls.read(intent, combat?.state.weapon, WEAPONS.length);
    }
    combat?.command(intent);
    const eye = sim.advance(elapsed / 1000, intent);
    show(elapsed / 1000, eye, frameCamera(elapsed / 1000, eye));
    view.render();
    if (combat?.state.status === 'over') fall(elapsed / 1000);
    bench?.drawn(view.drawn().calls, view.drawn().triangles);
  });
  let playing = false;
  let contextLost = false;

  const play = () => {
    if (contextLost) return;
    if (settings.gyro) void askMotion();
    void enterFullscreen();
    audio.unlock();
    awake.hold();
    guard.arm();
    leaveHome();
    playing = true;
    screens.showPlaying();
    // The Bench Walk and a held CI Pose show no buttons.
    hud.show(bench || held ? false : mode === 'walk' ? 'walk' : 'combat', settings.firstPerson);
    if (bench) bench.start();
    else controls.enable(combat?.state.status !== 'over');
    loop.start();
  };
  const stop = () => {
    playing = false;
    loop.stop();
    hud.show(false);
    controls.enable(false);
    awake.drop();
    // Nothing held carries over to the next fight or view.
    clearIntent(intent);
  };
  const pause = () => {
    if (!playing) return;
    stop();
    audio.pause();
    screens.showPause();
  };
  /** Ends any fight and puts the camera back to plain walking. */
  const disarm = () => {
    combat?.stop();
    if (combat) combatView.hide(combat);
    hud.show(false);
    view.setZoom(1);
    controls.setZoom(1);
    controls.setRevive(false);
    animate(0);
  };
  /** A battle, story or walk, chosen on the start or result screens. */
  const begin = (chosen: Mode) => {
    const story = storyOf(chosen);
    if (contextLost || !sim || !combat) return;
    // DeDee is held in the Rescue story, so someone else always plays it.
    if (story === 'rescue' && settings.character === CAPTIVE_ID) {
      takeCharacter(settings.spare);
      screens.markCharacter(settings.spare);
      const name = CHARACTERS.find((c) => c.id === settings.spare)!.name;
      screens.showNotice(`${strings.captiveSwitch} ${name}`, 4000);
    }
    leaveHome();
    disarm();
    openCell(false);
    mode = chosen;
    fallen = 0;
    if (!bench) sim.place(story === 'outpost' ? START : story === 'rescue' ? police.START : origin);
    rig?.reset();
    if (chosen !== 'walk') {
      const difficulty = difficultyOf(chosen);
      const mission =
        story === 'outpost'
          ? createOutpost(difficulty)
          : story === 'rescue'
            ? createRescue(difficulty, openCell)
            : undefined;
      // Rescuing her, DeDee joins only once freed; her model is read with the rest, so she appears at once.
      const squad = squadFor(settings.character).filter((id) => story !== 'rescue' || id !== CAPTIVE_ID);
      combat.start(difficulty, { squad, around: sim.player, mission });
      combatView.reset();
      hud.reset();
    }
    const eye = sim.eye();
    show(0, eye, frameCamera(0, eye));
    play();
  };
  const menu = () => {
    stop();
    audio.pause();
    disarm();
    screens.showStart();
    if (params.has('bench') || held || !sim) redraw();
    else showHome();
  };
  /** The fight is over: after a moment, the screen that says how it went. */
  const fall = (seconds: number) => {
    if (!fallen) controls.enable(false);
    fallen += seconds;
    if (fallen < FALL_SECONDS || !combat || mode === 'walk') return;
    stop();
    const { state, mission } = combat;
    const { wave, score, kills, squadKills, revives, won, difficulty } = state;
    if (mission) {
      const seconds = mission.seconds;
      const held = mission.story === 'rescue' ? combat.squad.find((m) => m.active && m.id === CAPTIVE_ID) : undefined;
      const vip = held && (held.down || held.lost ? 0 : held.health);
      screens.showMission(mode, { won, seconds, kills: kills + squadKills, revives, difficulty, vip });
    } else screens.showOver(mode, { wave, score, kills, best: keepBest(difficulty, score) });
  };
  const finishBench = () => {
    stop();
    screens.showFinished();
    bench?.finish();
  };

  const guard = createBackGuard(pause);
  const controls = createControls(canvas, root, pause);
  const hud = createCombatHud(root, {
    command: controls.command,
    choose: controls.choose,
    chooseSight: controls.chooseSight,
    addFire: controls.addFire,
    addFreeLook: controls.addFreeLook,
    addRevive: controls.addRevive,
    project: view.project,
    aim: view.aim,
    // The fight goes on under the map, with the player standing still.
    mapOpened: (open) => {
      if (open) controls.enable(false);
      else if (playing && combat?.state.status !== 'over') controls.enable(true);
    },
  });
  const base = import.meta.env.BASE_URL;
  const hdPack = createHdPack(base);
  const applySettings = () => {
    controls.setTouch(settings.touchSensitivity / 100);
    controls.setGyro(settings.gyro ? settings.gyroSensitivity / 100 : 0);
    audio.setEnabled(settings.sound);
    controls.setScope(settings.scopeSensitivity / 100);
    if (combat) {
      combat.state.autoFire = settings.autoFire;
      combat.state.aimAssist = settings.aimAssist;
    }
    if (rig) rig.firstPerson = settings.firstPerson;
    // Paused or on the start screen, show the view chosen at once.
    if (sim && !playing) redraw();
  };
  applySettings();
  // Touch rows are for touch screens; the Gyroscope rows also need a motion sensor to ask.
  const ask = 'DeviceMotionEvent' in window ? askMotion : undefined;
  const screens = createScreens(root, {
    start: begin,
    resume: play,
    pause,
    menu,
    coverChanged: () => lobbyChanged(),
    bench: params.has('bench'),
    customize: matchMedia('(pointer: coarse)').matches ? (done) => hud.edit(done) : undefined,
    settings: settingsRows(settings, applySettings, matchMedia('(pointer: coarse)').matches, ask, {
      current: chosen,
      size: () => hdPack.manifest().then((m) => m.bytes),
      downloaded: hdPack.downloaded,
      download: (progress) => hdPack.load(progress),
      // Reloading is the simplest clean switch; a `?hd` in the address would override the choice.
      restart: () => {
        const url = new URL(location.href);
        url.searchParams.delete('hd');
        location.replace(url);
      },
    }),
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      // Esc closes the Tactical Map first.
      if (hud.mapOpen) hud.closeMap();
      else pause();
    } else if (event.code === 'KeyM' && !event.repeat && playing && mode !== 'walk') hud.toggleMap();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    lobbyChanged();
  });
  // In a browser tab the back gesture first leaves fullscreen without touching history.
  document.addEventListener('fullscreenchange', () => !document.fullscreenElement && pause());
  window.addEventListener('pagehide', () => awake.drop());
  document.addEventListener('contextmenu', (event) => event.preventDefault());

  view.onContextChange(
    () => {
      contextLost = true;
      bench?.contextLost();
      pause();
      screens.showContextLost(true);
      lobbyChanged();
    },
    () => {
      contextLost = false;
      screens.showContextLost(false);
      view.render();
      lobbyChanged();
    },
  );

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      view.resize();
      if (home) redraw();
      else view.render();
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
  const updates = startServiceWorker({
    onUpdate: screens.showUpdate,
    onOfflineReady: screens.showOfflineReady,
    isOnHomeLobby: onHomeLobby,
  });
  /** Swaps in HD 3D, downloading the HD Pack first if needed. Classic stays when that fails. */
  const enterHd = async (loaded: WorldData, swaps: readonly Swapped[], cover: readonly Cover[]) => {
    const loading = (share: number) =>
      screens.showLoading(`${strings.hdLoading} ${Math.round(share * 100)}%`, share);
    try {
      loading(0);
      const files = await hdPack.load(loading);
      const { enterHd } = await import('./render/hd/hd');
      const starts = [POSES.spawn, START, police.START];
      const hd = await enterHd(view, loaded, files, swaps, combatView, settings.character, cover, LANDMARKS, starts);
      warmUp = hd.warm;
      missing = hd.missing;
      figure = hd.figure;
      chooseFigure = (id) => hd.figure.choose(id);
      hdSquad = hd.squad;
      combatView.useSquad(hdSquad);
      // Read behind the Home Lobby, so the Squad is ready by the time a battle starts.
      hdSquad.prepare(squadFor(settings.character));
      // Without the models there is only the soldier, so nothing to choose.
      if (CHARACTERS.some(({ file }) => files.has(file))) {
        screens.showCharacters(settings.character, takeCharacter, () => settings.spare);
      }
      combatView.useBots(hd.bots);
      // The HD soldiers bring their own shadows.
      shadows.mesh.visible = false;
      graphics = 'hd';
    } catch (error) {
      console.error(error);
      // In case a kept file is damaged, the next load checks every one.
      await hdPack.recheck().catch(console.warn);
      // The canvas has no multisampling: load once more as Classic, smoothed, unless the page could not
      // come back, offline and not yet served by the service worker.
      if ((navigator.serviceWorker?.controller || navigator.onLine) && askClassicOnce()) {
        location.reload();
        // Nothing more is set up on a page about to go.
        await new Promise(() => {});
      }
      screens.showNotice(strings.hdFailed);
    }
  };
  Promise.all([loadWorldPack(base), loadCity(base, { swaps: chosen === 'hd' })]).then(
    async ([pack, city]) => {
      // The cover and the story compounds go into the collision before anything looks at the town.
      const scattered = placeCover(pack, createWorldQuery(pack)).filter(
        ({ x, z }) => !outpostKeeps(x, z) && !police.policeKeeps(x, z),
      );
      const cover = [...scattered, ...outpostCover(), ...rescueCover()];
      const covered = withCover(pack, cover);
      // The cell door goes in first, so it is found again to open it.
      const boxes = [police.cellDoor(), ...police.policeBoxes(), ...outpostBoxes()];
      const loaded = withBoxes(covered, boxes, [...outpostTrunks(), ...police.policeTrunks()]);
      openCell = createDoor(loaded, covered.rings.length);
      world = loaded;
      look = createLookProbe(loaded, view.aim);
      view.setCity(city);
      if (chosen === 'hd') await enterHd(loaded, [...city.swaps, ...STORY_TREES], cover);
      const hd = graphics === 'hd';
      scenery = createOutpostScenery({
        hd,
        towers: !hd || missing.has('Watchtower'),
        crates: !hd || missing.has('AmmoCrate'),
        trees: !hd,
        // HD 3D draws the cover itself.
        cover: hd ? undefined : coverGeometry(cover),
      });
      view.add(...scenery.meshes);
      station = createPoliceScenery({
        hd,
        station: !hd || missing.has('TamuPoliceStation'),
        tower: !hd || missing.has('Watchtower'),
        trees: !hd,
      });
      view.add(...station.meshes);
      view.add(...figure.meshes, shadows.mesh);
      view.addCombat(combatView);
      if (graphics === 'hd') await view.warm();
      hud.setGround(city.ground.image as ImageBitmap);
      // Play starts at the Spawn Point beside Tamu Market.
      const away = (s: { x: number; z: number }) => Math.hypot(s.x - POSES.spawn.x, s.z - POSES.spawn.z);
      const start = loaded.spawns.reduce((best, spawn) => (away(spawn) < away(best) ? spawn : best));
      const query = createWorldQuery(loaded);
      origin = { x: start.x, z: start.z, yaw: start.heading };
      // Tests replay the same fight.
      combat = createCombat(loaded, query, params.has('e2e') ? seeded(1) : undefined);
      combat.state.autoFire = settings.autoFire;
      combat.state.aimAssist = settings.aimAssist;
      sim = createSim(
        query,
        origin,
        (intent, seconds) => combat!.step(sim!.player, intent, seconds),
        () => combat!.state.status === 'off',
      );
      rig = createCameraRig(query);
      rig.firstPerson = settings.firstPerson;
      redraw();
      if (params.has('bench')) {
        // Only the tests may shorten the Bench Walk.
        const short = params.has('e2e') ? Number(params.get('benchSeconds')) : 0;
        autoWalk = createAutoWalk(loaded.roads, planRoute(loaded.roads, start.node));
        bench = createBench(root, short || BENCH_SECONDS, {
          gpu: view.gpu,
          graphics,
          errors,
          loadMs: performance.now(),
          renderSize: () => [view.stats().width, view.stats().height],
        });
      }
      screens.showGraphics(graphics);
      screens.showStart();
      if (hdFailed) screens.showNotice(strings.hdFailed);
      if (!held && !params.has('bench')) showHome();
      installTestHooks(view, loaded, {
        player: sim.player,
        combat: () => combat!,
        hideFigure: () => {
          leaveHome();
          figure.hide();
        },
        graphics: () => graphics,
        stand: (pose) => {
          leaveHome();
          sim!.place({ x: pose.x, z: pose.z, yaw: pose.yaw });
          rig!.reset();
          const eye = sim!.eye();
          show(0, eye, frameCamera(0, eye));
          view.render();
        },
        step: (steps) => {
          controls.read(intent, combat!.state.weapon, WEAPONS.length);
          combat!.command(intent);
          const eye = sim!.run(steps, intent);
          show(steps * STEP, eye, frameCamera(steps * STEP, eye));
          view.render();
          if (combat!.state.status === 'over') fall(steps * STEP);
        },
      });
    },
    (error: unknown) => {
      console.error(error);
      screens.showFailure(strings.mapFailed);
    },
  );
}
