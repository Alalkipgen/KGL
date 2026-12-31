import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createControls } from '../../src/input/controls';
import { createIntent } from '../../src/sim/intent';

const DEGREE = Math.PI / 180;

/** Just enough of an element for the controls: events, a class list and a style. */
function element() {
  return Object.assign(new EventTarget(), {
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    clientWidth: 915,
    clientHeight: 412,
    hidden: false,
    className: '',
    append() {},
    appendChild: <T>(child: T) => child,
    setPointerCapture() {},
  });
}

function pointer(target: EventTarget, type: string, x: number, y: number, pointerId = 1) {
  const event = Object.assign(new Event(type), { clientX: x, clientY: y, pointerId, pointerType: 'touch' });
  target.dispatchEvent(event);
}

describe('the touch look controls', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { createElement: element }));
  });
  afterEach(() => vi.unstubAllGlobals());

  function play() {
    const canvas = element();
    const eye = element();
    const controls = createControls(
      canvas as unknown as HTMLCanvasElement,
      element() as unknown as HTMLElement,
      () => {},
    );
    controls.addFreeLook(eye as unknown as HTMLElement);
    controls.enable(true);
    const read = () => {
      const intent = createIntent();
      controls.read(intent);
      return intent;
    };
    /** Drags 100 dp right and 50 down, starting on the right half of the canvas or on the eye button. */
    const drag = (target: EventTarget) => {
      pointer(target, 'pointerdown', 600, 200);
      pointer(target, 'pointermove', 700, 250);
      pointer(target, 'pointerup', 700, 250);
      return read();
    };
    return { canvas, eye, controls, read, drag };
  }

  it('leaves Look Drag at its standard turn per dp', () => {
    const { canvas, drag } = play();
    const intent = drag(canvas);
    expect(intent.turn).toBeCloseTo(-100 * 0.22 * DEGREE);
    expect(intent.tilt).toBeCloseTo(-50 * 0.22 * DEGREE);
    expect(intent.freeTurn).toBe(0);
  });

  it('turns Free Look 4.8 times as far sideways and 2.8 times up and down, without turning the player', () => {
    const { canvas, eye, drag } = play();
    const look = drag(canvas);
    const free = drag(eye);
    expect(free.freeTurn).toBeCloseTo(4.8 * look.turn);
    expect(free.freeTilt).toBeCloseTo(2.8 * look.tilt);
    expect(free.turn).toBe(0);
    expect(free.tilt).toBe(0);
  });

  it('applies the touch sensitivity to both, and the Scope sensitivity only to Look Drag', () => {
    const { canvas, eye, controls, drag } = play();
    controls.setTouch(2);
    controls.setZoom(4);
    controls.setScope(1);
    expect(drag(canvas).turn).toBeCloseTo((-100 * 0.22 * DEGREE * 2) / 4);
    expect(drag(eye).freeTurn).toBeCloseTo(-100 * 0.22 * DEGREE * 4.8 * 2);
  });

  it('looks behind with about 170 dp of Free Look and all the way round with about 340 dp', () => {
    const { eye, read } = play();
    const turned = (dp: number) => {
      pointer(eye, 'pointerdown', 700, 200);
      for (let x = 1; x <= dp; x += 1) pointer(eye, 'pointermove', 700 - x, 200);
      pointer(eye, 'pointerup', 700 - dp, 200);
      return read().freeTurn / DEGREE;
    };
    expect(Math.abs(turned(170) - 180)).toBeLessThan(1);
    expect(Math.abs(turned(341) - 360)).toBeLessThan(1);
  });
});

describe('the REVIVE controls', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { createElement: element }));
  });
  afterEach(() => vi.unstubAllGlobals());

  function play() {
    const button = element();
    const controls = createControls(
      element() as unknown as HTMLCanvasElement,
      element() as unknown as HTMLElement,
      () => {},
    );
    controls.addRevive(button as unknown as HTMLElement);
    controls.enable(true);
    const key = (type: string, code: string) =>
      document.dispatchEvent(Object.assign(new Event(type), { code, repeat: false, altKey: false }));
    const read = () => {
      const intent = createIntent();
      controls.read(intent);
      return intent;
    };
    return { button, controls, key, read };
  }

  it.each(['KeyE', 'KeyF'])('holds REVIVE on %s, which does nothing else in reach of a squadmate', (code) => {
    const { controls, key, read } = play();
    key('keydown', code);
    expect(read().actions).not.toBe(0);
    key('keyup', code);
    controls.setRevive(true);
    key('keydown', code);
    expect(read()).toMatchObject({ revive: true, actions: 0 });
    expect(read().revive).toBe(true);
    key('keyup', code);
    expect(read().revive).toBe(false);
  });

  it('holds REVIVE while its button is touched, and lets go out of reach', () => {
    const { button, controls, read } = play();
    controls.setRevive(true);
    pointer(button, 'pointerdown', 450, 300, 7);
    expect(read().revive).toBe(true);
    pointer(button, 'pointerup', 450, 300, 7);
    expect(read().revive).toBe(false);
    pointer(button, 'pointerdown', 450, 300, 8);
    controls.setRevive(false);
    expect(read().revive).toBe(false);
  });
});
