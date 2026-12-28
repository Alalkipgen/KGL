/**
 * Touch, mouse, keyboard and gyroscope into one Intent. A pointer's role is fixed where it lands: the
 * Floating Joystick on the left, Look Drag on the right. Input Reset drops everything when the page
 * loses it.
 */
import type { Intent } from '../sim/intent';
import { addGyro } from './gyro';
import { readStick, STICK_RADIUS, type Stick } from './joystick';

const DEGREE = Math.PI / 180;
/** Look Drag, radians per CSS pixel (dp). */
const TOUCH_LOOK = 0.22 * DEGREE;
const MOUSE_LOOK = 0.12 * DEGREE;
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
const USED = new Set(Object.values(KEYS).flat());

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
  /** Look gathered since the last read. */
  const pending = { turn: 0, tilt: 0 };
  let touch = 1;
  let gyro = 0;
  let lastMotion = 0;

  function releaseStick() {
    stickPointer = null;
    stick.right = stick.forward = 0;
    stick.sprint = false;
    ring.classList.remove('held', 'sprint');
    ring.style.left = ring.style.top = knob.style.transform = '';
  }

  /** Input Reset: every pointer, key and pending turn. */
  function reset() {
    releaseStick();
    lookPointer = null;
    held.clear();
    pending.turn = pending.tilt = 0;
    lastMotion = 0;
  }

  function onMotion({ rotationRate: rate, timeStamp }: DeviceMotionEvent) {
    // The first event after a reset only starts the clock.
    const seconds = lastMotion ? Math.min(MOTION_GAP, (timeStamp - lastMotion) / 1000) : 0;
    lastMotion = timeStamp;
    if (rate?.alpha == null || rate.beta == null) return;
    addGyro(pending, rate.alpha, rate.beta, screen.orientation?.angle ?? 90, seconds, gyro);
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
      if (lookPointer !== null) return;
      lookPointer = pointerId;
      [last.x, last.y] = [x, y];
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
      pending.turn -= (event.clientX - last.x) * TOUCH_LOOK * touch;
      pending.tilt -= (event.clientY - last.y) * TOUCH_LOOK * touch;
      [last.x, last.y] = [event.clientX, event.clientY];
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
    pending.turn -= movementX * MOUSE_LOOK;
    pending.tilt -= movementY * MOUSE_LOOK;
  });
  document.addEventListener('pointerlockchange', () => {
    const was = locked;
    locked = document.pointerLockElement === canvas;
    // Esc releases the lock; the game pauses.
    if (was && !locked && enabled) onUnlock();
  });
  document.addEventListener('keydown', (event) => {
    if (!enabled || !USED.has(event.code)) return;
    held.add(event.code);
    event.preventDefault();
  });
  document.addEventListener('keyup', (event) => held.delete(event.code));

  function any(codes: string[]) {
    for (const code of codes) if (held.has(code)) return true;
    return false;
  }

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
    /** Look Drag sensitivity: 1 is the standard turn per dp. */
    setTouch(scale: number) {
      touch = scale;
    },
    /** Gyro Look sensitivity; 0 turns it off. */
    setGyro(scale: number) {
      gyro = scale;
      listen();
    },
    /** Writes this frame's Intent; the look since the last call is used up. */
    read(intent: Intent) {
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
      pending.turn = pending.tilt = 0;
    },
  };
}
