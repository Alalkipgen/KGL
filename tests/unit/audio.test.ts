import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEvents, EVENT, type CombatEvent } from '../../src/sim/events.ts';
import { createAudio } from '../../src/ui/audio.ts';

/** A stand-in for WebAudio that refuses, as browsers do, to ramp exponentially to zero. */
function webAudio(made: { connected: number; sources: { onended?: () => void }[] } = { connected: 0, sources: [] }) {
  const ramped: number[] = [];
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    exponentialRampToValueAtTime(value: number) {
      if (!(value > 0)) throw new RangeError(`The target value ${value} is out of range`);
      ramped.push(value);
    },
  });
  const node = (extra: object = {}) => {
    let linked = false;
    return {
      connect(to: unknown) {
        if (!linked) made.connected++;
        linked = true;
        return to;
      },
      disconnect() {
        if (linked) made.connected--;
        linked = false;
      },
      start() {},
      stop() {},
      ...extra,
    };
  };
  const source = (extra: object = {}) => {
    const created = node(extra) as { onended?: () => void };
    made.sources.push(created);
    return created;
  };
  class Context {
    state = 'running';
    currentTime = 0;
    sampleRate = 100;
    destination = node();
    createGain = () => node({ gain: param() });
    createStereoPanner = () => node({ pan: param() });
    createBiquadFilter = () => node({ frequency: param() });
    createOscillator = () => source({ frequency: param() });
    createBufferSource = () => source();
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

describe('a finished sound', () => {
  it('lets go of its nodes', () => {
    const made = { connected: 0, sources: [] as { onended?: () => void }[] };
    webAudio(made);
    const audio = createAudio();
    audio.unlock();
    // The master into the speakers.
    const settled = made.connected;
    audio.event({ type: EVENT.explosion, x: 30, y: 0, z: 30, value: 0 } as CombatEvent, ear);
    expect(made.connected).toBeGreaterThan(settled);
    for (const source of made.sources) source.onended!();
    expect(made.connected).toBe(settled);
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
