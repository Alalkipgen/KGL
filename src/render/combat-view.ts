/** Everything Wave Survival adds to the picture: Bots, effects and the Weapon in hand. */
import { magnification, type Combat } from '../sim/combat';
import type { Pose } from './poses';
import { createBots } from './bots';
import type { BlobShadows } from './figure';
import { createFx } from './fx';
import { createViewModel } from './viewmodel';

export function createCombatView(shadows: BlobShadows) {
  const bots = createBots(shadows);
  const fx = createFx();
  const viewModel = createViewModel();
  let zoom = 1;
  return {
    meshes: [...bots.meshes, ...fx.meshes],
    viewModel,
    /** Turns this frame's events into effects; the caller clears them after sound and HUD read them. */
    events(combat: Combat) {
      fx.from(combat.state.third && !combat.state.scoped);
      const { list, count } = combat.events;
      for (let i = 0; i < count; i++) {
        fx.event(list[i]);
        viewModel.event(list[i]);
      }
    },
    reset() {
      fx.reset();
    },
    /** Moves everything on by `seconds` and returns the magnification the camera should have now. */
    update(combat: Combat, seconds: number, eye: Pose, camera: Pose): number {
      bots.update(combat.bots);
      fx.update(combat, seconds, camera.x, camera.y, camera.z, camera.yaw);
      viewModel.update(combat.state, seconds, eye.x, eye.z);
      const aimed = magnification(combat.state);
      zoom += (aimed - zoom) * Math.min(1, seconds * 14);
      if (Math.abs(zoom - aimed) < 0.01) zoom = aimed;
      return zoom;
    },
    /** Takes it all off the screen, as walking without a fight does. */
    hide(combat: Combat) {
      zoom = 1;
      fx.reset();
      bots.update(combat.bots);
      fx.update(combat, 0, 0, 0, 0, 0);
      viewModel.hide();
    },
  };
}

export type CombatView = ReturnType<typeof createCombatView>;
