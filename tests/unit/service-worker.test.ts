import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startServiceWorker } from '../../src/ui/service-worker';

interface Options {
  onNeedRefresh: () => void;
  onRegisteredSW: (url: string, registration: { update: () => Promise<void> }) => void;
}

const pwa = vi.hoisted(() => ({ options: undefined as unknown, skipWaiting: (() => {}) as () => unknown }));
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: unknown) => {
    pwa.options = options;
    return async () => void pwa.skipWaiting();
  },
}));

describe('the Update Prompt', () => {
  let worker: EventTarget;
  let page: EventTarget & { visibilityState: string };
  const reload = vi.fn();
  const skipWaiting = vi.fn();
  const options = () => pwa.options as Options;
  /** The new service worker takes control. */
  const takeOver = () => worker.dispatchEvent(new Event('controllerchange'));

  beforeEach(() => {
    reload.mockReset();
    skipWaiting.mockReset();
    pwa.skipWaiting = skipWaiting;
    worker = Object.assign(new EventTarget(), { ready: new Promise(() => {}) });
    page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('navigator', { serviceWorker: worker });
    vi.stubGlobal('document', page);
    vi.stubGlobal('location', { reload });
  });
  afterEach(() => vi.unstubAllGlobals());

  function start(onLobby: boolean) {
    const state = { onLobby, apply: undefined as (() => void) | undefined };
    const updates = startServiceWorker({
      onUpdate: (apply) => (state.apply = apply),
      onOfflineReady: () => {},
      isOnHomeLobby: () => state.onLobby,
    });
    return { state, updates };
  }

  it('applies a new version by itself on the Home Lobby, and reloads once', () => {
    start(true);
    options().onNeedRefresh();
    expect(skipWaiting).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    takeOver();
    takeOver();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the new version waiting during play or Pause, until the player is back on the lobby', () => {
    const { state, updates } = start(false);
    options().onNeedRefresh();
    updates.homeShown();
    expect(state.apply).toBeDefined();
    expect(skipWaiting).not.toHaveBeenCalled();
    state.onLobby = true;
    updates.homeShown();
    expect(skipWaiting).toHaveBeenCalledTimes(1);
    takeOver();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('applies during play only when Update is tapped', () => {
    const { state } = start(false);
    options().onNeedRefresh();
    state.apply!();
    takeOver();
    expect(skipWaiting).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload a match begun while the new version was taking over', () => {
    const { state, updates } = start(true);
    options().onNeedRefresh();
    state.onLobby = false;
    takeOver();
    expect(reload).not.toHaveBeenCalled();
    state.onLobby = true;
    updates.homeShown();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('ignores the first visit taking control of the page', () => {
    start(true);
    takeOver();
    expect(reload).not.toHaveBeenCalled();
  });

  it('looks for a new version each time the game comes back into view', () => {
    start(true);
    const update = vi.fn(async () => {});
    options().onRegisteredSW('sw.js', { update });
    page.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);
  });
});
