import { describe, expect, it } from 'vitest';
import { createWakeLock } from '../../src/ui/wake-lock.ts';

/** A screen that can be hidden, and a Wake Lock that records what it hands out. */
function phone({ refuse = false } = {}) {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const locks: (EventTarget & { released: boolean; release(): Promise<void> })[] = [];
  const wakeLock = {
    async request() {
      if (refuse) throw new Error('NotAllowedError');
      const lock = Object.assign(new EventTarget(), {
        released: false,
        async release() {
          if (lock.released) return;
          lock.released = true;
          lock.dispatchEvent(new Event('release'));
        },
      });
      locks.push(lock);
      return lock as unknown as WakeLockSentinel;
    },
  };
  const see = async (state: DocumentVisibilityState) => {
    page.visibilityState = state;
    // As browsers do, a hidden page loses its lock.
    if (state === 'hidden') await locks.at(-1)?.release();
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { page, wakeLock, locks, see };
}

const settle = () => new Promise((done) => setTimeout(done));
const held = (locks: { released: boolean }[]) => locks.filter((lock) => !lock.released).length;

describe('Wake Lock', () => {
  it('keeps the screen on from hold until drop, with one lock', async () => {
    const { page, wakeLock, locks } = phone();
    const awake = createWakeLock({ wakeLock }, page);
    awake.hold();
    awake.hold();
    await settle();
    expect(locks).toHaveLength(1);
    expect(held(locks)).toBe(1);
    awake.drop();
    await settle();
    expect(held(locks)).toBe(0);
  });

  it('asks again on return, only while still held', async () => {
    const { page, wakeLock, locks, see } = phone();
    const awake = createWakeLock({ wakeLock }, page);
    awake.hold();
    await settle();
    await see('hidden');
    expect(held(locks)).toBe(0);
    await see('visible');
    await settle();
    expect(locks).toHaveLength(2);
    expect(held(locks)).toBe(1);
    awake.drop();
    await see('hidden');
    await see('visible');
    await settle();
    expect(locks).toHaveLength(2);
  });

  it('waits until the page is visible', async () => {
    const { page, wakeLock, locks, see } = phone();
    await see('hidden');
    createWakeLock({ wakeLock }, page).hold();
    await settle();
    expect(locks).toHaveLength(0);
    await see('visible');
    await settle();
    expect(held(locks)).toBe(1);
  });

  it('releases a lock that arrives after play stopped', async () => {
    const { page, wakeLock, locks } = phone();
    const awake = createWakeLock({ wakeLock }, page);
    awake.hold();
    awake.drop();
    await settle();
    expect(locks).toHaveLength(1);
    expect(held(locks)).toBe(0);
  });

  it('stays silent where it is unsupported or refused', async () => {
    const { page, wakeLock } = phone({ refuse: true });
    for (const nav of [{}, { wakeLock }]) {
      const awake = createWakeLock(nav, page);
      expect(() => awake.hold()).not.toThrow();
      await settle();
      expect(() => awake.drop()).not.toThrow();
    }
  });
});
