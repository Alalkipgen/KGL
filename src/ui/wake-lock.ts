/**
 * Wake Lock: keeps the screen on while a match or walk is played, as a player may hide or aim for a long
 * while without touching it. The browser lets it go when the page is hidden, so it is asked for again on
 * return. Where it is unsupported or refused, as on low battery, the screen dims as usual, silently.
 */
export function createWakeLock(
  nav: { wakeLock?: Pick<WakeLock, 'request'> } = navigator,
  page: Pick<Document, 'visibilityState' | 'addEventListener'> = document,
) {
  let wanted = false;
  let asking = false;
  let lock: WakeLockSentinel | undefined;

  const ask = async () => {
    if (!wanted || asking || lock || page.visibilityState !== 'visible') return;
    asking = true;
    try {
      const got = await nav.wakeLock?.request('screen');
      if (!got || got.released) return;
      // Play may have stopped while the browser was deciding.
      if (!wanted) return await got.release();
      lock = got;
      got.addEventListener('release', () => {
        if (lock === got) lock = undefined;
      });
    } catch {
      // Refused: the screen dims as usual.
    } finally {
      asking = false;
    }
  };
  page.addEventListener('visibilitychange', () => void ask());

  return {
    /** Keeps the screen on until `drop`. */
    hold() {
      wanted = true;
      void ask();
    },
    drop() {
      wanted = false;
      lock?.release().catch(() => {});
      lock = undefined;
    },
  };
}
