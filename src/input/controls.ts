/**
 * Touch, mouse, keyboard and gyroscope into one Intent. A pointer's role is fixed where it lands: the
 * Floating Joystick on the left, Look Drag on the right, the Fire button, which also drags the look, and
 * the Free Look button, which looks round without turning. Holding Alt is Free Look with a mouse. REVIVE is
 * held on its button or on E or F, which then do nothing else. Input Reset drops everything when the page
 * loses it.
 */
import { ACTION, type Intent } from '../sim/intent';
import { addGyro } from './gyro';
import { readStick, STICK_RADIUS, type Stick } from './joystick';

const DEGREE = Math.PI / 180;
/** Look Drag, radians per CSS pixel (dp). */
const TOUCH_LOOK = 0.22 * DEGREE;
const MOUSE_LOOK = 0.12 * DEGREE;
/**
 * A Free Look drag turns this much further than Look Drag: about 170 dp sideways looks behind and 340 dp
 * goes all the way round. Up and down stays steadier.
 */
const FREE_LOOK_YAW_MULT = 4.8;
const FREE_LOOK_PITCH_MULT = 2.8;
/** Nothing that drags starts closer to a screen edge: the back gesture and home bar live there. */
const EDGE = 32;
/** The share of the width, from the left, where the Floating Joystick appears. */
const STICK_ZONE = 0.45;
/** Some browsers report a huge mouse jump on locking; larger steps are dropped. */
const SPIKE = 200;
/** Seconds: a longer pause between motion events counts as this much, so it never becomes a swing. */
const MOTION_GAP = 0.1;

const KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
};
const ALT = ['AltLeft', 'AltRight'];
const REVIVE_KEYS = ['KeyE', 'KeyF'];
/** Keys the page must not also act on: Space would press a focused button. */
const USED = new Set([...Object.values(KEYS).flat(), ...ALT, ...REVIVE_KEYS, 'Space']);
/** One-off Combat keys; the digits pick Weapons and the wheel steps through them. */
const ACTIONS: Record<string, number> = {
  KeyR: ACTION.reload,
  KeyG: ACTION.throw,
  KeyT: ACTION.nextThrow,
  KeyQ: ACTION.scope,
  KeyC: ACTION.crouch,
  KeyZ: ACTION.prone,
  Space: ACTION.jump,
  KeyF: ACTION.medkit,
  KeyV: ACTION.wall,
  KeyB: ACTION.strike,
  KeyX: ACTION.swap,
  KeyE: ACTION.sight,
  KeyH: ACTION.peekLeft,
  KeyJ: ACTION.peekRight,
  Backquote: ACTION.holster,
};
const DIGIT = /^Digit([0-9])$/;

export function createControls(canvas: HTMLCanvasElement, root: HTMLElement, onUnlock: () => void) {
  const ring = document.createElement('div');
  ring.className = 'stick';
  ring.hidden = true;
  const knob = ring.appendChild(document.createElement('div'));
  knob.className = 'stick-knob';
  root.append(ring);

  let enabled = false;
  let locked = false;
  let stickPointer: number | null = null;
  let lookPointer: number | null = null;
  const origin = { x: 0, y: 0 };
  const last = { x: 0, y: 0 };
  const stick: Stick = { right: 0, forward: 0, sprint: false };
  const held = new Set<string>();
  /** Look gathered since the last read, and the same for Free Look. */
  const pending = { turn: 0, tilt: 0 };
  const free = { turn: 0, tilt: 0 };
  let freePointer: number | null = null;
  let freeButton: HTMLElement | undefined;
  const freeLast = { x: 0, y: 0 };
  /** Fingers holding REVIVE, and whether a DOWN squadmate is in reach. */
  const reviving = new Set<number>();
  let revivable = false;
  let touch = 1;
  let gyro = 0;
  let lastMotion = 0;
  /** Magnification of the scope; looking slows with it, by `scoped` percent more or less. */
  let zoom = 1;
  let scoped = 1;
  /** Fingers holding a Fire button, and the mouse button. */
  const firing = new Set<number>();
  let mouse = false;
  let actions = 0;
  let weapon = -1;
  let sight = -1;
  /** Steps through Weapons with the mouse wheel. */
  let wheel = 0;

  function releaseStick() {
    stickPointer = null;
    stick.right = stick.forward = 0;
    stick.sprint = false;
    ring.classList.remove('held', 'sprint');
    ring.style.left = ring.style.top = knob.style.transform = '';
  }

  function releaseFree() {
    freePointer = null;
    freeButton?.classList.remove('is-active');
  }

  /** Input Reset: every pointer, key and pending turn. */
  function reset() {
    releaseStick();
    releaseFree();
    lookPointer = null;
    held.clear();
    pending.turn = pending.tilt = free.turn = free.tilt = 0;
    lastMotion = 0;
    firing.clear();
    reviving.clear();
    mouse = false;
    actions = wheel = 0;
    weapon = sight = -1;
  }

  /** Radians of view per radian of thumb, mouse or phone at this magnification. */
  const slow = () => (zoom > 1 ? scoped / zoom : 1);

  /** Makes a pointer the one that drags the look. */
  function follow(event: PointerEvent) {
    lookPointer = event.pointerId;
    [last.x, last.y] = [event.clientX, event.clientY];
  }

  function drag(event: PointerEvent) {
    pending.turn -= (event.clientX - last.x) * TOUCH_LOOK * touch * slow();
    pending.tilt -= (event.clientY - last.y) * TOUCH_LOOK * touch * slow();
    [last.x, last.y] = [event.clientX, event.clientY];
  }

  function onMotion({ rotationRate: rate, timeStamp }: DeviceMotionEvent) {
    // The first event after a reset only starts the clock.
    const seconds = lastMotion ? Math.min(MOTION_GAP, (timeStamp - lastMotion) / 1000) : 0;
    lastMotion = timeStamp;
    if (rate?.alpha == null || rate.beta == null) return;
    const out = looking() ? free : pending;
    addGyro(out, rate.alpha, rate.beta, screen.orientation?.angle ?? 90, seconds, gyro * slow());
  }

  /** The sensor is listened to only while it is used, to spare the battery. */
  function listen() {
    if (enabled && gyro) window.addEventListener('devicemotion', onMotion);
    else window.removeEventListener('devicemotion', onMotion);
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!enabled) return;
    if (event.pointerType === 'mouse') {
      // Chrome refuses a lock asked for too soon after Esc; the next click works.
      if (!locked) Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      return;
    }
    const { clientX: x, clientY: y, pointerId } = event;
    const { clientWidth: width, clientHeight: height } = canvas;
    if (x < EDGE || y < EDGE || x > width - EDGE || y > height - EDGE) return;
    if (x < width * STICK_ZONE) {
      if (stickPointer !== null) return;
      stickPointer = pointerId;
      [origin.x, origin.y] = [x, y];
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      ring.classList.add('held');
    } else {
      // A new drag takes the look from a finger on Fire, so claw grips can hold Fire and aim.
      if (lookPointer !== null && !firing.has(lookPointer)) return;
      follow(event);
    }
    canvas.setPointerCapture(pointerId);
    event.preventDefault();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId === stickPointer) {
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      readStick(dx, dy, stick);
      const scale = Math.min(1, STICK_RADIUS / (Math.hypot(dx, dy) || 1));
      knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
      ring.classList.toggle('sprint', stick.sprint);
    } else if (event.pointerId === lookPointer) {
      drag(event);
    }
  });

  const release = (pointerId: number) => {
    if (pointerId === stickPointer) releaseStick();
    else if (pointerId === lookPointer) lookPointer = null;
  };
  canvas.addEventListener('pointerup', (event) => release(event.pointerId));
  canvas.addEventListener('pointercancel', reset);
  // After a normal release the role is already free; only a capture taken away resets.
  canvas.addEventListener('lostpointercapture', (event) => {
    if (event.pointerId === stickPointer || event.pointerId === lookPointer) reset();
  });
  window.addEventListener('blur', reset);
  window.addEventListener('resize', reset);
  document.addEventListener('visibilitychange', reset);

  document.addEventListener('mousemove', ({ movementX, movementY }) => {
    if (!enabled || !locked || Math.abs(movementX) > SPIKE || Math.abs(movementY) > SPIKE) return;
    const out = any(ALT) ? free : pending;
    out.turn -= movementX * MOUSE_LOOK * slow();
    out.tilt -= movementY * MOUSE_LOOK * slow();
  });
  document.addEventListener('mousedown', (event) => {
    if (!enabled || !locked) return;
    if (event.button === 0) mouse = true;
    else if (event.button === 2) actions |= ACTION.scope;
  });
  document.addEventListener('mouseup', (event) => event.button === 0 && (mouse = false));
  document.addEventListener(
    'wheel',
    ({ deltaY }) => enabled && locked && deltaY && (wheel = Math.sign(deltaY)),
    { passive: true },
  );
  document.addEventListener('pointerlockchange', () => {
    const was = locked;
    locked = document.pointerLockElement === canvas;
    // Esc releases the lock; the game pauses.
    if (was && !locked && enabled) onUnlock();
  });
  document.addEventListener('keydown', (event) => {
    if (!enabled) return;
    const digit = DIGIT.exec(event.code);
    if (!event.repeat && digit) weapon = (Number(digit[1]) + 9) % 10;
    // In reach of a DOWN squadmate, E and F revive instead.
    if (!event.repeat && !(revivable && REVIVE_KEYS.includes(event.code))) actions |= ACTIONS[event.code] ?? 0;
    // Alt with a key is a browser menu shortcut.
    if (event.altKey) event.preventDefault();
    if (!USED.has(event.code)) return;
    held.add(event.code);
    event.preventDefault();
  });
  document.addEventListener('keyup', (event) => {
    // Letting Alt go would otherwise move the focus to the browser's menu, and Space press a button.
    if (held.delete(event.code) && (ALT.includes(event.code) || event.code === 'Space')) event.preventDefault();
  });

  function any(codes: string[]) {
    for (const code of codes) if (held.has(code)) return true;
    return false;
  }

  const looking = () => freePointer !== null || any(ALT);

  return {
    /** Turns the controls on for play and off, dropping what is held, for everything else. */
    enable(on: boolean) {
      enabled = on;
      ring.hidden = !on;
      listen();
      if (on) return;
      reset();
      if (locked) document.exitPointerLock();
    },
    /**
     * Makes a button a Fire button: held, it fires, and while no other finger looks, its finger drags the
     * look. Its events stay off the canvas.
     */
    addFire(target: HTMLElement) {
      target.addEventListener('pointerdown', (event) => {
        if (!enabled) return;
        firing.add(event.pointerId);
        if (lookPointer === null) follow(event);
        target.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      target.addEventListener('pointermove', (event) => {
        if (event.pointerId === lookPointer && firing.has(event.pointerId)) drag(event);
      });
      const lift = (event: PointerEvent) => {
        if (!firing.delete(event.pointerId)) return;
        if (lookPointer === event.pointerId) lookPointer = null;
      };
      target.addEventListener('pointerup', lift);
      target.addEventListener('pointercancel', lift);
      target.addEventListener('lostpointercapture', lift);
    },
    /** Makes a button the REVIVE button: held, it revives. */
    addRevive(target: HTMLElement) {
      target.addEventListener('pointerdown', (event) => {
        if (!enabled) return;
        reviving.add(event.pointerId);
        target.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      const lift = (event: PointerEvent) => void reviving.delete(event.pointerId);
      target.addEventListener('pointerup', lift);
      target.addEventListener('pointercancel', lift);
      target.addEventListener('lostpointercapture', lift);
    },
    /** Whether a DOWN squadmate is in reach; out of reach, the button held lets go. */
    setRevive(available: boolean) {
      revivable = available;
      if (!available) reviving.clear();
    },
    /** Makes a button the Free Look button: held, its finger's drag looks round, not turning the player. */
    addFreeLook(target: HTMLElement) {
      freeButton = target;
      target.addEventListener('pointerdown', (event) => {
        if (!enabled || freePointer !== null) return;
        freePointer = event.pointerId;
        [freeLast.x, freeLast.y] = [event.clientX, event.clientY];
        target.classList.add('is-active');
        target.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      target.addEventListener('pointermove', (event) => {
        if (event.pointerId !== freePointer) return;
        free.turn -= (event.clientX - freeLast.x) * TOUCH_LOOK * FREE_LOOK_YAW_MULT * touch;
        free.tilt -= (event.clientY - freeLast.y) * TOUCH_LOOK * FREE_LOOK_PITCH_MULT * touch;
        [freeLast.x, freeLast.y] = [event.clientX, event.clientY];
      });
      const lift = (event: PointerEvent) => {
        if (event.pointerId === freePointer) releaseFree();
      };
      target.addEventListener('pointerup', lift);
      target.addEventListener('pointercancel', lift);
      target.addEventListener('lostpointercapture', lift);
    },
    /** Presses one-off ACTION bits, from the Combat HUD. */
    command(bits: number) {
      actions |= bits;
    },
    /** Switches to the Weapon at `index`. */
    choose(index: number) {
      weapon = index;
    },
    /** Magnification of the scope, 1 without one. */
    setZoom(to: number) {
      zoom = to;
    },
    /** Puts a Scope on the Weapon in hand. */
    chooseSight(index: number) {
      sight = index;
    },
    /** Scope sensitivity: 1 turns the picture as far on screen as without a scope. */
    setScope(scale: number) {
      scoped = scale;
    },
    /** Look Drag sensitivity: 1 is the standard turn per dp. */
    setTouch(scale: number) {
      touch = scale;
    },
    /** Gyro Look sensitivity; 0 turns it off. */
    setGyro(scale: number) {
      gyro = scale;
      listen();
    },
    /**
     * Writes this frame's Intent; the look and one-off commands since the last call are used up.
     * `current` and `count` are the Weapon held and how many there are, for the mouse wheel.
     */
    read(intent: Intent, current = 0, count = 1) {
      const x = Number(any(KEYS.right)) - Number(any(KEYS.left));
      const y = Number(any(KEYS.forward)) - Number(any(KEYS.back));
      if (x || y) {
        const length = Math.hypot(x, y);
        intent.right = x / length;
        intent.forward = y / length;
        intent.sprint = any(KEYS.sprint);
      } else {
        intent.right = stick.right;
        intent.forward = stick.forward;
        intent.sprint = stick.sprint;
      }
      intent.turn = pending.turn;
      intent.tilt = pending.tilt;
      intent.freeLook = looking();
      intent.freeTurn = free.turn;
      intent.freeTilt = free.tilt;
      pending.turn = pending.tilt = free.turn = free.tilt = 0;
      intent.fire = firing.size > 0 || mouse;
      intent.revive = reviving.size > 0 || any(REVIVE_KEYS);
      intent.actions = actions;
      intent.weapon = wheel ? (current + wheel + count) % count : weapon;
      intent.sight = sight;
      actions = wheel = 0;
      weapon = sight = -1;
    },
  };
}
