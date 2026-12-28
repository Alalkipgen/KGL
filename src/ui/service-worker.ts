import { registerSW } from 'virtual:pwa-register';

interface Events {
  /** A new version is waiting; `apply` activates it and reloads. Never called without a tap. */
  onUpdate: (apply: () => void) => void;
  onOfflineReady: () => void;
}

/** Update Prompt and Offline Ready. */
export function startServiceWorker({ onUpdate, onOfflineReady }: Events) {
  if (!('serviceWorker' in navigator)) return;
  const update = registerSW({
    immediate: true,
    onNeedRefresh: () =>
      onUpdate(() => {
        // Reload here, after the tap. The plugin's own reload skips a page's first visit.
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
          once: true,
        });
        void update();
      }),
    // A tap in another tab must not reload a game in progress.
    onNeedReload: () => {},
    onRegisterError: (error) => console.error('Service worker registration failed', error),
  });
  void waitForPrecache().then(onOfflineReady);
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
