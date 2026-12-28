/**
 * Combat HUD: crosshair and hit marker, health and armor, wave and score, the minimap, banners, the
 * action buttons on the right and the Weapon picker. Text changes only when its value does.
 */
import { PLAYER_HEALTH, type Combat } from '../sim/combat';
import { EVENT, type CombatEvent } from '../sim/events';
import { ACTION } from '../sim/intent';
import type { Actor } from '../sim/sim-loop';
import { ARMOR, SIGHTS, THROWS, WEAPONS } from '../sim/weapons';
import { el } from './dom';
import { createLayout } from './layout';
import { createReticle } from './reticle';
import { createMinimap } from './minimap';
import { strings } from './strings';

export interface HudControls {
  command: (bits: number) => void;
  choose: (weapon: number) => void;
  chooseSight: (sight: number) => void;
  addFire: (button: HTMLElement) => void;
}

/** A button that acts the moment it is touched, even while another finger holds the Floating Joystick. */
export function press(className: string, label: string, act: () => void): HTMLButtonElement {
  const button = el('button', { class: className, text: label });
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    act();
  });
  return button;
}

const rounds = (n: number) => (Number.isFinite(n) ? String(n) : '∞');

/** Writes text only when the value changes, so the HUD costs no layout in a quiet frame. */
function text(node: HTMLElement) {
  let shown = '';
  return (value: string) => {
    if (value !== shown) node.textContent = shown = value;
  };
}

export function createCombatHud(root: HTMLElement, controls: HudControls) {
  const map = createMinimap();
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
  const healthFill = el('i');
  const armorFill = el('i');
  const healthText = el('span');
  const bars = el(
    'div',
    { class: 'hud-bars' },
    el('div', { class: 'hud-armor' }, armorFill),
    el('div', { class: 'hud-health' }, healthFill, healthText),
  );

  const weaponName = el('b');
  const weaponAmmo = el('span');
  const reloadBar = el('i');
  const weapon = press('hud-weapon', '', () => toggle(!!picker.hidden));
  weapon.append(weaponName, weaponAmmo, reloadBar);
  weapon.setAttribute('aria-label', strings.weapons);

  const fire = el('button', { class: 'hud-button hud-fire', text: strings.fire });
  const fireLeft = el('button', { class: 'hud-button hud-fire-left', text: strings.fire });
  fireLeft.setAttribute('aria-label', strings.leftFire);
  controls.addFire(fire);
  controls.addFire(fireLeft);
  const action = (name: string, label: string, bits: number) =>
    press(`hud-button hud-${name}`, label, () => controls.command(bits));
  const scoped = action('zoom', strings.aim, ACTION.scope);
  const crouch = action('crouch', strings.crouch, ACTION.crouch);
  const reload = action('reload', strings.reload, ACTION.reload);
  const throwOne = action('throw', '', ACTION.throw);
  const nextThrow = action('next', '»', ACTION.nextThrow);
  nextThrow.setAttribute('aria-label', strings.nextThrow);
  const medkit = action('medkit', '', ACTION.medkit);
  const wall = action('wall', '', ACTION.wall);
  const strike = action('strike', '', ACTION.strike);
  const sight = press('hud-button hud-sight', '', () => {
    toggle(false);
    sights.hidden = !sights.hidden;
  });
  sight.setAttribute('aria-label', strings.scope);
  const sightChoices = SIGHTS.map((s, i) =>
    press('hud-sight-choice', s.label, () => {
      controls.chooseSight(i);
      sights.hidden = true;
    }),
  );
  const sights = el('div', { class: 'hud-sights' }, ...sightChoices);
  sights.hidden = true;

  const choices = WEAPONS.map((w, i) => {
    const name = el('b', { text: w.name });
    const ammo = el('span');
    const choice = press('hud-choice', '', () => {
      controls.choose(i);
      toggle(false);
    });
    choice.append(name, ammo);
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
    map.canvas,
    status,
    banner,
    feed,
    warning,
    bars,
    weapon,
    fire,
    fireLeft,
    scoped,
    crouch,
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
  const layout = createLayout(hud, {
    map: map.canvas,
    bars,
    weapon,
    fire,
    fireLeft,
    aim: scoped,
    sight,
    crouch,
    reload,
    throw: throwOne,
    next: nextThrow,
    medkit,
    wall,
    strike,
  });

  const write = {
    status: text(status),
    weapon: text(weaponName),
    ammo: text(weaponAmmo),
    health: text(healthText),
    throw: text(throwOne),
    medkit: text(medkit),
    wall: text(wall),
    strike: text(strike),
    sight: text(sight),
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

  function announce(value: string, seconds = 2) {
    banner.textContent = value;
    announced = seconds;
  }

  function mark(head: boolean) {
    marker.classList.toggle('head', head);
    marked = head ? 0.22 : 0.12;
  }

  function line(value: string) {
    feed.textContent = value;
    fed = 1.2;
  }

  return {
    setGround: map.setGround,
    show(on: boolean) {
      hud.hidden = !on;
      if (!on) toggle(false);
    },
    /** Lets the player move and size the buttons, then calls `done`. */
    edit(done: () => void) {
      const hidden = hud.hidden;
      hud.hidden = false;
      toggle(false);
      sights.hidden = true;
      // Show every button, with sample labels where no fight has filled them in.
      for (const button of [scoped, sight, strike]) button.hidden = false;
      write.weapon('M4');
      write.ammo(`30 / ${rounds(Infinity)}`);
      write.sight(SIGHTS[3].label);
      write.throw(`${THROWS[0].name} ${THROWS[0].carried}`);
      write.medkit(`${strings.medkit} 2`);
      write.wall(`${strings.wall} 3`);
      write.strike(`${strings.strike} 1`);
      warning.hidden = true;
      banner.style.opacity = feed.style.opacity = vignette.style.opacity = from.style.opacity = '0';
      layout.open(() => {
        hud.hidden = hidden;
        done();
      });
    },
    reset() {
      marked = hurt = announced = fed = mapIn = source.life = 0;
      toggle(false);
      sights.hidden = true;
    },
    event(e: CombatEvent) {
      switch (e.type) {
        case EVENT.hit:
          return mark(false);
        case EVENT.headshot:
          return mark(true);
        case EVENT.kill:
          return line(e.value ? `${strings.headshot} +150` : `${strings.kill} +100`);
        case EVENT.hurt:
          hurt = Math.min(1, hurt + 0.3 + e.value / 40);
          source = { x: e.x, z: e.z, life: 1 };
          return;
        case EVENT.wave:
          return announce(`${strings.wave} ${e.value}`);
        case EVENT.cleared:
          return announce(`${strings.waveCleared} +${500 * e.value}`, 2.5);
        case EVENT.uav:
          return announce(strings.uavOnline);
        case EVENT.strikeReady:
          return announce(strings.strikeReady);
        case EVENT.empty:
          return line(strings.noAmmo);
      }
    },
    /** Brings the HUD up to date; `seconds` since the last call. */
    update(combat: Combat, player: Actor, seconds: number) {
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
      aim.hidden = aiming || held.kind === 'mortar';
      aim.classList.toggle('on', state.onTarget);
      from.style.opacity = Math.min(1, source.life * 2).toFixed(2);
      if (source.life) {
        // Clockwise from straight ahead.
        const bearing = player.yaw - Math.atan2(player.x - source.x, player.z - source.z);
        from.style.transform = `rotate(${bearing.toFixed(2)}rad)`;
      }

      write.status(
        state.status === 'break'
          ? `${strings.wave} ${state.wave + 1} … ${Math.ceil(state.pause)}   ${strings.score} ${state.score}`
          : `${strings.wave} ${state.wave} · ${combat.botsLeft()} ${strings.left} · ${strings.score} ${state.score}`,
      );
      healthFill.style.transform = `scaleX(${(state.health / PLAYER_HEALTH).toFixed(2)})`;
      healthFill.classList.toggle('low', state.health < 30);
      armorFill.style.transform = `scaleX(${(state.armor / ARMOR.most).toFixed(2)})`;
      write.health(String(Math.ceil(state.health)));
      write.weapon(held.name);
      write.ammo(
        held.kind === 'melee' ? '—' : `${state.ammo[state.weapon]} / ${rounds(state.reserve[state.weapon])}`,
      );
      reloadBar.style.transform = `scaleX(${state.reloading ? (1 - state.reloading / held.reload).toFixed(2) : 0})`;
      write.throw(`${THROWS[state.throwKind].name} ${state.throws[state.throwKind]}`);
      write.medkit(state.healing ? `${strings.medkit} …` : `${strings.medkit} ${state.medkits}`);
      write.wall(`${strings.wall} ${state.walls}`);
      write.strike(`${strings.strike} ${state.strikes}`);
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
      if (!picker.hidden) {
        choices.forEach(({ choice, ammo }, i) => {
          choice.classList.toggle('chosen', i === state.weapon);
          ammo(WEAPONS[i].kind === 'melee' ? '—' : `${state.ammo[i]} / ${rounds(state.reserve[i])}`);
        });
      }
      mapIn -= seconds;
      if (mapIn <= 0) {
        mapIn = 0.1;
        map.draw(combat, player);
      }
    },
  };
}

export type CombatHud = ReturnType<typeof createCombatHud>;
