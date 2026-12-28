const GUARD = 'kglBackGuard';

/**
 * Back Guard: a history entry that the Android back gesture pops instead of leaving the game.
 * `arm` must run inside a tap, or Chrome may skip the entry.
 */
export function createBackGuard(onBack: () => void) {
  window.addEventListener('popstate', () => {
    if (!history.state?.[GUARD]) onBack();
  });
  return {
    arm() {
      if (!history.state?.[GUARD]) history.pushState({ [GUARD]: true }, '');
    },
  };
}
