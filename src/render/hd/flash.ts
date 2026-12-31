/**
 * HD 3D's flash lights: a warm point light where the player or a Bot fires, and a bigger one where something
 * blows up, lighting the soldiers, the walls and the ground around for a moment.
 */
import { PointLight, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { EVENT, type CombatEvent } from '../../sim/events';
import { WEAPONS } from '../../sim/weapons';

const COLOUR = 0xffaa44;
// Kept low enough that what stands next to the muzzle turns orange, not white.
const SHOT = { power: 12, reach: 8, seconds: 0.065 };
const BLAST = { power: 80, reach: 18, seconds: 0.24 };
/** Metres the light sits ahead of the muzzle, so the soldier firing is not washed out. */
const AHEAD = 0.35;

export function createFlash(scene: Scene, muzzle: (out: Vector3) => boolean) {
  const light = new PointLight(COLOUR, 0, SHOT.reach, 2);
  light.matrixAutoUpdate = true;
  scene.add(light);
  const forward = new Vector3();
  let power = 0;
  let span = 1;
  let left = 0;
  let last = 0;
  /** Set when the player fired and the light has yet to find the muzzle. */
  let mine = false;

  const start = (kind: typeof SHOT) => {
    // A blast keeps the light over a shot fired while it glows.
    if (left > 0 && kind.power < power) return false;
    power = kind.power;
    span = left = kind.seconds;
    light.distance = kind.reach;
    last = performance.now();
    return true;
  };

  return {
    event(e: CombatEvent) {
      if (e.type === EVENT.shot) {
        const kind = WEAPONS[e.value].kind;
        if ((kind === 'bullet' || kind === 'rocket') && start(SHOT)) mine = true;
      } else if (e.type === EVENT.enemyShot || e.type === EVENT.allyShot) {
        if (start(SHOT)) {
          mine = false;
          forward.set(e.tx - e.x, e.ty - e.y, e.tz - e.z).normalize();
          light.position.set(e.x, e.y, e.z).addScaledVector(forward, AHEAD);
        }
      } else if (e.type === EVENT.explosion && start(BLAST)) {
        mine = false;
        light.position.set(e.x, e.y + 1, e.z);
      }
    },
    /** Places the player's flash at the muzzle in view, or just ahead of the eye, and fades it. */
    update(camera: PerspectiveCamera) {
      if (left <= 0) return;
      if (mine) {
        mine = false;
        camera.getWorldDirection(forward);
        if (muzzle(light.position)) light.position.addScaledVector(forward, AHEAD);
        else {
          light.position.copy(camera.position).addScaledVector(forward, 0.9);
          light.position.y -= 0.15;
        }
      }
      const now = performance.now();
      left -= (now - last) / 1000;
      last = now;
      light.intensity = left > 0 ? power * (left / span) : 0;
    },
  };
}
