/** The Gyroscope sensitivity the player picked, kept on the phone. */
import { strings } from './strings';

const KEY = 'kgl.gyro';

function stored(): number {
  try {
    return Number(localStorage.getItem(KEY));
  } catch {
    return 0;
  }
}

export function createGyroSetting(
  levels: readonly number[],
  ask: () => Promise<boolean>,
  apply: (level: number) => void,
) {
  let level = stored();
  if (!levels.includes(level)) level = levels[0];
  apply(level);
  return {
    label: () => `${strings.gyro}: ${level ? `${level}×` : strings.off}`,
    /** The next level round. Call inside a tap. */
    async next() {
      const next = levels[(levels.indexOf(level) + 1) % levels.length];
      if (next && !(await ask())) return;
      level = next;
      try {
        localStorage.setItem(KEY, String(level));
      } catch {
        // Private mode: the choice lasts for this visit only.
      }
      apply(level);
    },
    /** Asks again where the browser forgets between visits. Call inside a tap. */
    renew() {
      if (level) void ask();
    },
  };
}

export type GyroSetting = ReturnType<typeof createGyroSetting>;
