/**
 * Home Lobby framing: the player stands on a market street facing the low evening sun, and the camera
 * stands before them and a little to one side, so they are left of centre with the live street behind.
 */
import { EYE_HEIGHT } from '../sim/sim-loop';
import { WEAPONS } from '../sim/weapons';
import type { PlayerPose } from './player';
import type { Pose } from './poses';

/** Where the player stands: the market street at the Spawn Point, facing west into the low sun. */
export const STAGE = { x: 162.7, z: 195, yaw: 1.3 };
/** Radians the figure turns off square to the camera, towards the middle of the screen. */
const TURN = 0.22;
/** Metres from the feet to the top of the characters' heads and hats. */
export const HEAD = 1.78;
/** Share of a wide screen's height left above the head, so the title never covers it. */
export const HEADROOM = 0.19;
/** Where the figure stands across a wide screen, from 0 at the left edge. */
export const ACROSS = 0.4;
/** The lens, in vertical degrees: longer than in play, so the figure keeps its proportions. */
export const LENS = 35;
/** Metres the camera tips up to the middle of the picture, for a slight heroic angle. */
const TILT = 0.12;
/** The slow drift of the camera about the figure: radians to each side and radians per second. */
const DRIFT = 0.045;
const DRIFT_RATE = 0.25;

// Never −1: were the rifle renamed, the figure would hold the first Weapon rather than none.
const RIFLE = Math.max(
  0,
  WEAPONS.findIndex((weapon) => weapon.name === 'M4'),
);

/** The figure standing at the ready. */
export const lobbyFigure = (): PlayerPose => ({
  x: STAGE.x,
  z: STAGE.z,
  yaw: STAGE.yaw + TURN,
  eye: EYE_HEIGHT,
  lean: 0,
  weapon: RIFLE,
  unarmed: false,
  down: false,
  pitch: 0,
  aim: false,
  fired: false,
});

/** The screen's aspect ratio, or undefined while it measures nothing, as during a rotation. */
export const lobbyAspect = (width: number, height: number) =>
  width > 0 && height > 0 ? width / height : undefined;

/** Writes the camera into `out` for a screen of this aspect ratio, `seconds` into the drift. */
export function lobbyCamera(aspect: number, seconds: number, out: Pose): Pose {
  const wide = aspect >= 1;
  // Metres of the world the screen is tall at the figure: its feet sit at the bottom edge, or higher on a
  // tall screen, which also has to fit it across.
  const tall = wide ? (HEAD + 0.1) / (1 - HEADROOM) : Math.max(2.9, 1.4 / aspect);
  const headroom = wide ? HEADROOM : 0.24;
  const middle = HEAD + headroom * tall - tall / 2;
  const away = tall / 2 / Math.tan((LENS * Math.PI) / 360);
  // Metres the camera looks past the figure to its right, so the figure sits left of the middle.
  const aside = wide ? (0.5 - ACROSS) * tall * aspect : 0;
  const yaw = STAGE.yaw + Math.PI + DRIFT * Math.sin(seconds * DRIFT_RATE);
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  out.x = STAGE.x - forwardX * away + rightX * aside;
  out.z = STAGE.z - forwardZ * away + rightZ * aside;
  out.y = middle - TILT;
  out.yaw = yaw;
  out.pitch = Math.atan2(TILT, away);
  return out;
}
