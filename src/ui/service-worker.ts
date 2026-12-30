import { registerSW } from 'virtual:pwa-register';

interface Events {
  /** A new version is waiting; `apply` activates it and reloads. It is the Update button's tap. */
  onUpdate: (apply: () => void) => void;
  onOfflineReady: () => void;
  /** The player is on the Home Lobby with nothing over it, so a reload interrupts nothing. */
  isOnHomeLobby: () => boolean;
}

/**
 * Update Prompt and Offline Ready. A new version waits during play and Pause; on the Home Lobby it is
 * applied by itself. Call `homeShown` whenever the player may have come back to the Home Lobby.
 */
export function startServiceWorker({ onUpdate, onOfflineReady, isOnHomeLobby }: Events) {
  if (!('serviceWorker' in navigator)) return { homeShown() {} };
  /** A new version is known and this page still runs the old one. */
  let pending = false;
  /** The new service worker controls this page already, so only the reload is left. */
  let activated = false;
  let tapped = false;
  let reloading = false;
  const reload = () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  };
  const apply = () => {
    if (activated) reload();
    else void update();
  };
  const homeShown = () => {
    if (pending && isOnHomeLobby()) apply();
  };
  // Reload here: the plugin's own reload skips a page's first visit. Without a tap, only the Home Lobby
  // reloads, so a match begun meanwhile, or another tab's update, never ends a game in progress.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!pending) return;
    activated = true;
    if (tapped || isOnHomeLobby()) reload();
  });
  const update = registerSW({
    immediate: true,
    onNeedRefresh: () => {
      pending = true;
      onUpdate(() => {
        tapped = true;
        apply();
      });
      homeShown();
    },
    onNeedReload: () => {},
    onRegisteredSW: (_url, registration) => {
      if (!registration) return;
      // An installed app can stay open for days, so look again each time it comes back into view.
      document.addEventListener('visibilitychange', () => {
        // Offline, the check fails and the next return tries again.
        if (document.visibilityState === 'visible') void registration.update().catch(() => {});
      });
    },
    onRegisterError: (error) => console.error('Service worker registration failed', error),
  });
  void waitForPrecache().then(onOfflineReady);
  return { homeShown };
}

async function waitForPrecache() {
  // An active worker has stored every precached file, or its install would have failed.
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
    );
  }
  // Ask the browser not to evict the game when storage runs low.
  await navigator.storage?.persist?.().catch(() => false);
}
