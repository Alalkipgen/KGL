/**
 * Gyro Look: turning the phone turns the camera. DeviceMotion rates are about the phone's own axes
 * (alpha its X, beta its Y, in degrees per second), so they are turned to the screen's axes first.
 */

/** Sensitivities to pick from: camera turn per phone turn. 0 is off. */
export const GYRO_LEVELS = [0, 1, 2, 3];
/** Slower than this, in degrees per second, is eased off, so a resting hand does not drift. */
const STEADY = 1.5;
const DEGREE = Math.PI / 180;

/** Adds `seconds` of rotation to `out`; `angle` is how far the screen is turned from the phone's own. */
export function addGyro(
  out: { turn: number; tilt: number },
  alpha: number,
  beta: number,
  angle: number,
  seconds: number,
  scale: number,
) {
  const sin = Math.sin(angle * DEGREE);
  const cos = Math.cos(angle * DEGREE);
  // Around the axis up the screen turns left; around the axis to its right looks up.
  const turn = sin * alpha + cos * beta;
  const tilt = cos * alpha - sin * beta;
  const amount = seconds * scale * DEGREE * Math.min(1, Math.hypot(turn, tilt) / STEADY);
  out.turn += turn * amount;
  out.tilt += tilt * amount;
}

/**
 * iOS hands out motion only after asking, inside a tap. Chrome has the same call and may answer
 * `prompt` while the events still arrive, so only a plain refusal counts.
 */
export async function askMotion(): Promise<boolean> {
  const motion = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
  if (!motion.requestPermission) return true;
  return (await motion.requestPermission().catch(() => 'denied')) !== 'denied';
}
