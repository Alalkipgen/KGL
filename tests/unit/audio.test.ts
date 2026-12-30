import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEvents, EVENT, type CombatEvent } from '../../src/sim/events.ts';
import { createAudio } from '../../src/ui/audio.ts';

/** A stand-in for WebAudio that refuses, as browsers do, to ramp exponentially to zero. */
function webAudio() {
  const ramped: number[] = [];
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    exponentialRampToValueAtTime(value: number) {
      if (!(value > 0)) throw new RangeError(`The target value ${value} is out of range`);
      ramped.push(value);
    },
  });
  const node = (extra: object = {}) => ({ connect: (to: unknown) => to, start() {}, stop() {}, ...extra });
  class Context {
    state = 'running';
    currentTime = 0;
    sampleRate = 100;
    destination = node();
    createGain = () => node({ gain: param() });
    createStereoPanner = () => node({ pan: param() });
    createBiquadFilter = () => node({ frequency: param() });
    createOscillator = () => node({ frequency: param() });
    createBufferSource = () => node();
    createBuffer = () => ({ getChannelData: () => new Float32Array(100) });
    resume = async () => {};
    suspend = async () => {};
  }
  vi.stubGlobal('AudioContext', Context);
  return ramped;
}

const ear = { x: 0, z: 0, yaw: 0 };

afterEach(() => vi.unstubAllGlobals());

describe('Game Sound', () => {
  it.each(['explosion', 'burn', 'smoke'] as const)('plays a far-off %s without failing', (name) => {
    const ramped = webAudio();
    const audio = createAudio();
    audio.unlock();
    const events = createEvents();
    // Past the reach of hearing, where the nearness of a sound is nothing.
    events.add(EVENT[name], 5, 200, 0, 0);
    const failed = vi.fn();
    events.drain((event) => audio.event(event, ear), failed);
    expect(failed).not.toHaveBeenCalled();
    expect(events.count).toBe(0);
    // The faint part of the sound still plays.
    expect(ramped.length).toBeGreaterThan(0);
  });
});

describe('combat events', () => {
  it('are each heard once and dropped, even when one fails', () => {
    const events = createEvents();
    events.add(EVENT.explosion);
    events.add(EVENT.kill);
    const heard: number[] = [];
    const failed = vi.fn();
    const hear = (event: CombatEvent) => {
      if (event.type === EVENT.explosion) throw new RangeError('no sound');
      heard.push(event.type);
    };
    events.drain(hear, failed);
    events.drain(hear, failed);
    expect(heard).toEqual([EVENT.kill]);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(events.count).toBe(0);
  });
});
