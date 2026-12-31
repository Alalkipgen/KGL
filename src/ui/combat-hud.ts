/**
 * Combat HUD: crosshair and hit marker, health and armor, wave and score, the minimap, banners, the Squad,
 * the round picture buttons, two Weapon slots and the Weapon picker, a story's objective waypoint and the
 * Tactical Map. Text and pictures change only when their values do.
 */
import { PLAYER_HEALTH, type Combat } from '../sim/combat';
import { EVENT, type CombatEvent } from '../sim/events';
import { ACTION } from '../sim/intent';
import type { Actor } from '../sim/sim-loop';
import { ARMOR, SIGHTS, THROWS, WEAPON, WEAPONS } from '../sim/weapons';
import { el, press } from './dom';
import { GUN_ICON, ICON, picture } from './icons';
import { createLayout } from './layout';
import { createReticle } from './reticle';
import { createMinimap } from './minimap';
import { createOverheadBars } from './overhead';
import { createSquadHud, type SquadHudControls } from './squad-hud';
import { strings } from './strings';
import { createTacticalMap } from './tactical-map';
import { createWaypoint, objectiveOf, type Objective, type WaypointControls } from './waypoint';

export interface HudControls extends SquadHudControls, WaypointControls {
  command: (bits: number) => void;
  choose: (weapon: number) => void;
  chooseSight: (sight: number) => void;
  addFire: (button: HTMLElement) => void;
  addFreeLook: (button: HTMLElement) => void;
  /** The Tactical Map opened or closed: the game's controls wait while it is open. */
  mapOpened: (open: boolean) => void;
}

/** What the HUD needs of the Camera Rig. */
export interface LookState {
  firstPerson: boolean;
  lookingAway: boolean;
}

/** What a story announces, by the number it gives its objective. */
const OBJECTIVES: Record<number, string> = {
  1: strings.breached,
  2: strings.takeFlag,
  3: strings.insideStation,
  4: strings.dedeeFreed,
};

const rounds = (n: number) => (Number.isFinite(n) ? String(n) : '∞');

const ammoText = (kind: string, ammo: number, reserve: number) =>
  kind === 'melee' ? '—' : `${ammo} / ${rounds(reserve)}`;

/** Applies a value only when it changes, so the HUD costs no layout in a quiet frame. */
function changed(apply: (value: string) => void) {
  let shown = '';
  return (value: string) => {
    if (value !== shown) apply((shown = value));
  };
}
const text = (node: HTMLElement) => changed((value) => (node.textContent = value));
const art = (node: HTMLElement) => changed((svg) => (node.innerHTML = svg));

/** A round button with a picture instead of words; `label` is what screen readers say. */
function round(name: string, svg: string, label: string, act: () => void) {
  const button = press(`hud-button hud-${name}`, '', act);
  button.setAttribute('aria-label', label);
  button.append(picture(svg));
  return button;
}

/** The small number in a button's corner. */
function badge(button: HTMLElement) {
  const node = el('em', { class: 'hud-count' });
  button.append(node);
  return node;
}

export function createCombatHud(root: HTMLElement, controls: HudControls) {
  const map = createMinimap();
  const squad = createSquadHud(controls);
  const waypoint = createWaypoint(controls);
  const overhead = createOverheadBars(controls);
  const goalSpot: Objective = { x: 0, y: 0, z: 0, label: '' };
  /** The Squad of the fight drawn last, for the names in the feed, and its story. */
  let mates: Combat['squad'] = [];
  let tale: string | undefined;
  const aim = el('div', { class: 'hud-aim' }, el('i'), el('i'), el('i'), el('i'));
  const marker = el('div', { class: 'hud-hit' });
  const vignette = el('div', { class: 'hud-hurt' });
  const from = el('div', { class: 'hud-from' }, el('i'));
  const reticle = createReticle();
  const scope = reticle.overlay;
  const status = el('div', { class: 'hud-status' });
  const banner = el('div', { class: 'hud-banner' });
  const feed = el('div', { class: 'hud-feed' });
  const warning = el('div', { class: 'hud-warning', text: strings.incoming });
  // A story's objective, with the flag's progress once it can be taken.
  const goal = el('span');
  const taken = el('i');
  const capture = el('div', { class: 'hud-capture' }, taken);
  const objective = el('div', { class: 'hud-objective' }, goal, capture);
  objective.hidden = true;
  const healthFill = el('i');
  const armorFill = el('i');
  const healthText = el('span');
  const bars = el(
    'div',
    { class: 'hud-bars' },
    el('div', { class: 'hud-armor' }, armorFill),
    el('div', { class: 'hud-health' }, healthFill, healthText),
  );

  // The two Weapon slots at the bottom, as in phone shooters. Picking another Weapon fills the one in use.
  const slots: number[] = [WEAPON.m4, WEAPON.pistol];
  let active = 0;
  const slotViews = slots.map((_, i) => {
    const gun = el('span', { class: 'hud-gun' });
    const name = el('b');
    const ammo = el('span', { class: 'hud-ammo' });
    const bar = el('i');
    // The slot in use stows its Weapon and draws it again; the other switches to its own.
    const button = press('hud-slot', '', () => {
      toggle(false);
      if (i === active) controls.command(ACTION.holster);
      else controls.choose(slots[i]);
    });
    button.append(el('em', { text: String(i + 1) }), gun, name, ammo, bar, el('small', { text: strings.draw }));
    return { button, gun: art(gun), name: text(name), ammo: text(ammo), bar };
  });
  const all = press('hud-all', '', () => toggle(!!picker.hidden));
  all.setAttribute('aria-label', strings.weapons);
  all.append(picture(ICON.backpack));
  const weapon = el('div', { class: 'hud-weapon' }, ...slotViews.map((v) => v.button), all);

  const fireButton = (name: string, label: string) => {
    const button = el('button', { class: `hud-button hud-${name}` }, picture(ICON.fire));
    button.setAttribute('aria-label', label);
    controls.addFire(button);
    return button;
  };
  const fire = fireButton('fire', strings.fire);
  const fireLeft = fireButton('fire-left', strings.leftFire);
  const freeLook = el('button', { class: 'hud-button hud-freelook' }, picture(ICON.eye));
  freeLook.setAttribute('aria-label', strings.freeLook);
  controls.addFreeLook(freeLook);
  const action = (name: string, svg: string, label: string, bits: number) =>
    round(name, svg, label, () => controls.command(bits));
  const scoped = action('zoom', ICON.scope, strings.scope, ACTION.scope);
  const crouch = action('crouch', ICON.crouch, strings.crouch, ACTION.crouch);
  const prone = action('prone', ICON.prone, strings.prone, ACTION.prone);
  const jump = action('jump', ICON.jump, strings.jump, ACTION.jump);
  const peekLeft = action('peek-left', ICON.peekLeft, strings.peekLeft, ACTION.peekLeft);
  const peekRight = action('peek-right', ICON.peekRight, strings.peekRight, ACTION.peekRight);
  const reload = action('reload', ICON.reload, strings.reload, ACTION.reload);
  const throwOne = action('throw', ICON.Frag, strings.throwIt, ACTION.throw);
  const throwArt = art(throwOne.querySelector('span')!);
  const nextThrow = action('next', ICON.next, strings.nextThrow, ACTION.nextThrow);
  const medkit = action('medkit', ICON.medkit, strings.medkit, ACTION.medkit);
  const wall = action('wall', ICON.wall, strings.wall, ACTION.wall);
  const strike = action('strike', ICON.strike, strings.strike, ACTION.strike);
  const counted = { throw: throwOne, medkit, wall, strike };
  const counts = Object.fromEntries(
    Object.entries(counted).map(([name, button]) => [name, text(badge(button))]),
  ) as Record<keyof typeof counted, (value: string) => void>;
  /** The count in the corner; a button with nothing left is faded. */
  const count = (name: keyof typeof counted, value: number) => {
    counts[name](String(value));
    counted[name].classList.toggle('empty', !value);
  };
  const sightLabel = el('span');
  const sight = press('hud-sight', '', () => {
    toggle(false);
    sights.hidden = !sights.hidden;
  });
  sight.setAttribute('aria-label', strings.changeScope);
  sight.append(sightLabel);
  const sightChoices = SIGHTS.map((s, i) =>
    press('hud-sight-choice', s.label, () => {
      controls.chooseSight(i);
      sights.hidden = true;
    }),
  );
  const sights = el('div', { class: 'hud-sights' }, ...sightChoices);
  sights.hidden = true;

  const choices = WEAPONS.map((w, i) => {
    const gun = picture(GUN_ICON[w.name], 'hud-gun');
    const ammo = el('span');
    const choice = press('hud-choice', '', () => {
      controls.choose(i);
      toggle(false);
    });
    choice.append(gun, el('b', { text: w.name }), ammo);
    return { choice, ammo: text(ammo) };
  });
  const picker = el('div', { class: 'hud-picker' }, ...choices.map((c) => c.choice));
  picker.hidden = true;

  const hud = el(
    'div',
    { class: 'hud' },
    vignette,
    scope,
    aim,
    marker,
    from,
    waypoint.element,
    overhead.element,
    map.canvas,
    status,
    banner,
    feed,
    warning,
    objective,
    ...squad.elements,
    bars,
    weapon,
    fire,
    fireLeft,
    freeLook,
    scoped,
    crouch,
    prone,
    jump,
    peekLeft,
    peekRight,
    reload,
    throwOne,
    nextThrow,
    medkit,
    wall,
    strike,
    sight,
    sights,
    picker,
  );
  hud.hidden = true;
  root.prepend(hud);
  // Added after the HUD and the screens, so the map lies over them.
  const tactical = createTacticalMap(root, controls.mapOpened);
  map.canvas.setAttribute('role', 'button');
  map.canvas.setAttribute('aria-label', strings.tacticalMap);
  // A tap on the corner map opens it, even while another finger holds the Floating Joystick.
  let tapped: { id: number; x: number; y: number } | null = null;
  map.canvas.addEventListener('pointerdown', (event) => {
    // A right click aims and a middle click does nothing: neither opens the map.
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    tapped = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.preventDefault();
  });
  // A finger taken away by the browser is not a tap.
  const forget = (event: PointerEvent) => {
    if (tapped?.id === event.pointerId) tapped = null;
  };
  map.canvas.addEventListener('pointercancel', forget);
  map.canvas.addEventListener('pointerup', (event) => {
    const down = tapped;
    tapped = null;
    if (!down || down.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) < 12) tactical.show();
  });
  const layout = createLayout(hud, {
    map: map.canvas,
    bars,
    weapon,
    fire,
    fireLeft,
    aim: scoped,
    freeLook,
    sight,
    crouch,
    prone,
    jump,
    peekLeft,
    peekRight,
    reload,
    throw: throwOne,
    next: nextThrow,
    medkit,
    wall,
    strike,
  });

  const write = {
    goal: text(goal),
    status: text(status),
    health: text(healthText),
    sight: text(sightLabel),
  };
  /** Seconds left of the hit marker, hurt flash, banner and feed line, and to the next map drawing. */
  let marked = 0;
  let hurt = 0;
  let announced = 0;
  let fed = 0;
  let mapIn = 0;
  /** World position the last hit came from, and seconds its arrow stays. */
  let source = { x: 0, z: 0, life: 0 };

  function toggle(open: boolean) {
    picker.hidden = !open;
    if (open) sights.hidden = true;
  }

  function drawSlots(ammo: (weapon: number) => string, holstered = false) {
    slotViews.forEach((view, i) => {
      const id = slots[i];
      view.gun(GUN_ICON[WEAPONS[id].name]);
      view.name(WEAPONS[id].name);
      view.ammo(ammo(id));
      view.button.classList.toggle('active', i === active);
      view.button.classList.toggle('chosen', i === active && !holstered);
    });
  }

  function announce(value: string, seconds = 2) {
    banner.textContent = value;
    announced = seconds;
  }

  /** The objective line under the Squad: what to do, and how the capture or the cell's lock goes. */
  function story(mission: Combat['mission']) {
    objective.hidden = !mission;
    // The banner makes way for the objective.
    banner.classList.toggle('story', !!mission);
    if (!mission) return;
    const { story, phase, progress, contested, holding } = mission;
    const opening = story === 'rescue' && phase !== 'escort' && progress > 0;
    capture.hidden = phase !== 'capture' && !opening;
    const share = Math.floor(progress * 100);
    if (story === 'rescue') {
      const goal = phase === 'breach' ? strings.objRescue : phase === 'unlock' ? strings.objUnlock : strings.objEscort;
      write.goal(opening ? `${goal} · ${strings.openingCell} ${share}%` : goal);
      capture.classList.remove('contested');
      if (opening) taken.style.transform = `scaleX(${progress.toFixed(3)})`;
      return;
    }
    if (phase !== 'capture') {
      write.goal(phase === 'breach' ? strings.objBreach : strings.objHold);
      return;
    }
    const doing =
      progress >= 1
        ? strings.clearRing
        : contested
          ? strings.contested
          : holding
            ? `${strings.capturing} ${share}%`
            : strings.reachRing;
    write.goal(`${strings.objCapture} · ${doing}`);
    capture.classList.toggle('contested', contested && progress < 1);
    taken.style.transform = `scaleX(${progress.toFixed(3)})`;
  }

  function mark(head: boolean) {
    marker.classList.toggle('head', head);
    marked = head ? 0.22 : 0.12;
  }

  function line(value: string, seconds = 1.2) {
    feed.textContent = value;
    fed = seconds;
  }

  return {
    setGround(image: CanvasImageSource & { width: number }) {
      map.setGround(image);
      tactical.setGround(image);
    },
    /** A Free Walk shows only Jump and Free Look, the latter not with First-Person on. */
    show(mode: 'combat' | 'walk' | false, firstPerson = false) {
      hud.hidden = !mode;
      hud.classList.toggle('walk', mode === 'walk');
      if (mode === 'walk') freeLook.hidden = firstPerson;
      if (mode === 'combat') return;
      toggle(false);
      tactical.close();
      waypoint.hide();
      overhead.hide();
    },
    get mapOpen() {
      return tactical.open;
    },
    toggleMap() {
      if (tactical.open) tactical.close();
      else tactical.show();
    },
    closeMap: () => tactical.close(),
    /** Lets the player move and size the buttons, then calls `done`. */
    edit(done: () => void) {
      const hidden = hud.hidden;
      const walking = hud.classList.contains('walk');
      const unlooked = freeLook.hidden;
      hud.hidden = false;
      hud.classList.remove('walk');
      toggle(false);
      tactical.close();
      waypoint.hide();
      overhead.hide();
      sights.hidden = true;
      // Show every button, with sample labels where no fight has filled them in.
      for (const button of [scoped, sight, strike, freeLook]) button.hidden = false;
      weapon.classList.remove('holstered');
      drawSlots((id) => ammoText(WEAPONS[id].kind, WEAPONS[id].magazine, Infinity));
      write.sight(SIGHTS[3].label);
      count('throw', THROWS[0].carried);
      count('medkit', 2);
      count('wall', 3);
      count('strike', 1);
      warning.hidden = true;
      banner.style.opacity = feed.style.opacity = vignette.style.opacity = from.style.opacity = '0';
      squad.hide();
      layout.open(() => {
        hud.hidden = hidden;
        hud.classList.toggle('walk', walking);
        freeLook.hidden = unlooked;
        done();
      });
    },
    reset() {
      marked = hurt = announced = fed = mapIn = source.life = 0;
      squad.hide();
      slots.splice(0, 2, WEAPON.m4, WEAPON.pistol);
      active = 0;
      toggle(false);
      sights.hidden = true;
      tactical.reset();
      waypoint.hide();
      overhead.hide();
    },
    event(e: CombatEvent) {
      const news = squad.line(e, mates);
      if (news) return e.type === EVENT.joined ? announce(news) : line(news, 2.2);
      switch (e.type) {
        case EVENT.hit:
          return mark(false);
        case EVENT.headshot:
          return mark(true);
        case EVENT.kill:
          // A squadmate's kill scores nothing.
          return e.value === 2 ? undefined : line(e.value ? `${strings.headshot} +150` : `${strings.kill} +100`);
        case EVENT.hurt:
          hurt = Math.min(1, hurt + 0.3 + e.value / 40);
          source = { x: e.x, z: e.z, life: 1 };
          return;
        case EVENT.wave:
          return announce(`${strings.wave} ${e.value}`);
        case EVENT.cleared:
          return announce(`${strings.waveCleared} +${500 * e.value}`, 2.5);
        case EVENT.objective:
          return announce(OBJECTIVES[e.value], 2.5);
        case EVENT.won:
          return announce(tale === 'rescue' ? strings.rescued : strings.captured, 3);
        case EVENT.uav:
          return announce(strings.uavOnline);
        case EVENT.strikeReady:
          return announce(strings.strikeReady);
        case EVENT.empty:
          return line(strings.noAmmo);
      }
    },
    /** Brings the HUD up to date; `seconds` since the last call. */
    update(combat: Combat, player: Actor, seconds: number, look?: LookState) {
      const { state } = combat;
      const held = WEAPONS[state.weapon];
      const fitted = state.sight[state.weapon];
      const aiming = state.scoped && fitted >= 0;
      marked = Math.max(0, marked - seconds);
      hurt = Math.max(0, hurt - seconds * 1.4);
      announced = Math.max(0, announced - seconds);
      fed = Math.max(0, fed - seconds);
      source.life = Math.max(0, source.life - seconds);
      marker.style.opacity = marked ? '1' : '0';
      const low = state.health < 30 ? 0.35 : 0;
      vignette.style.opacity = Math.max(hurt, low).toFixed(2);
      banner.style.opacity = Math.min(1, announced * 2).toFixed(2);
      feed.style.opacity = Math.min(1, fed * 2).toFixed(2);
      warning.hidden = state.raid.warning <= 0;
      reticle.show(aiming ? fitted : -1);
      aim.hidden = aiming || held.kind === 'mortar' || !!look?.lookingAway;
      freeLook.hidden = !!look?.firstPerson || state.scoped;
      weapon.classList.toggle('holstered', state.holstered);
      aim.classList.toggle('on', state.onTarget);
      aim.classList.toggle('blocked', state.blocked);
      mates = combat.squad;
      const over = state.status === 'over';
      const lock = combat.mission?.captive && combat.mission.holding && !over ? combat.mission.progress : -1;
      tale = combat.mission?.story;
      squad.update(mates, over ? -1 : state.revivable, lock, over || tactical.open);
      // No bars over the Tactical Map, through a Scope or once the fight is over.
      if (over || tactical.open || aiming) overhead.hide();
      else overhead.update(combat, player, seconds);
      from.style.opacity = Math.min(1, source.life * 2).toFixed(2);
      if (source.life) {
        // Clockwise from straight ahead.
        const bearing = player.yaw - Math.atan2(player.x - source.x, player.z - source.z);
        from.style.transform = `rotate(${bearing.toFixed(2)}rad)`;
      }

      const mission = combat.mission;
      write.status(
        mission
          ? `${strings.enemies} ${combat.botsLeft()} · ${strings.score} ${state.score}`
          : state.status === 'break'
            ? `${strings.wave} ${state.wave + 1} … ${Math.ceil(state.pause)}   ${strings.score} ${state.score}`
            : `${strings.wave} ${state.wave} · ${combat.botsLeft()} ${strings.left} · ${strings.score} ${state.score}`,
      );
      story(mission);
      healthFill.style.transform = `scaleX(${(state.health / PLAYER_HEALTH).toFixed(2)})`;
      healthFill.classList.toggle('low', state.health < 30);
      armorFill.style.transform = `scaleX(${(state.armor / ARMOR.most).toFixed(2)})`;
      write.health(String(Math.ceil(state.health)));
      if (state.weapon !== slots[active]) {
        const other = slots.indexOf(state.weapon);
        if (other >= 0) active = other;
        else slots[active] = state.weapon;
      }
      drawSlots((id) => ammoText(WEAPONS[id].kind, state.ammo[id], state.reserve[id]), state.holstered);
      const reloaded = state.reloading ? 1 - state.reloading / held.reload : 0;
      slotViews.forEach(({ bar }, i) => {
        bar.style.transform = `scaleX(${i === active ? reloaded.toFixed(2) : 0})`;
      });
      throwArt(ICON[THROWS[state.throwKind].name]);
      count('throw', state.throws[state.throwKind]);
      count('medkit', state.medkits);
      if (state.healing) counts.medkit('…');
      count('wall', state.walls);
      count('strike', state.strikes);
      strike.hidden = !state.strikes;
      scoped.hidden = held.mount < 0 && held.zoom <= 1;
      sight.hidden = held.mount < 0;
      if (held.mount < 0) sights.hidden = true;
      else {
        write.sight(SIGHTS[fitted].label);
        if (!sights.hidden) {
          sightChoices.forEach((choice, i) => {
            choice.hidden = i > held.mount;
            choice.classList.toggle('chosen', i === fitted);
          });
        }
      }
      scoped.classList.toggle('chosen', state.scoped);
      crouch.classList.toggle('chosen', state.crouched);
      prone.classList.toggle('chosen', state.prone);
      peekLeft.classList.toggle('chosen', state.lean < 0);
      peekRight.classList.toggle('chosen', state.lean > 0);
      if (!picker.hidden) {
        choices.forEach(({ choice, ammo }, i) => {
          choice.classList.toggle('chosen', i === state.weapon);
          ammo(ammoText(WEAPONS[i].kind, state.ammo[i], state.reserve[i]));
        });
      }
      const goal = over ? null : objectiveOf(mission, goalSpot);
      tactical.update(combat, player, goal, seconds);
      // Through a Scope only the sight shows, and the Tactical Map covers the waypoint and the Minimap.
      if (aiming || tactical.open) waypoint.hide();
      else waypoint.update(goal, player.x, player.z);
      // Covered, the Minimap waits, and is drawn on the first frame after.
      if (tactical.open) mapIn = 0;
      else if ((mapIn -= seconds) <= 0) {
        mapIn = 0.1;
        map.draw(combat, player, tactical.pin, goal);
      }
    },
  };
}

export type CombatHud = ReturnType<typeof createCombatHud>;
