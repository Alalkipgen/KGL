/** Everything Wave Survival adds to the picture: Bots, the Squad, effects and the Weapon in hand. */
import { magnification, type Combat } from '../sim/combat';
import type { CombatEvent } from '../sim/events';
import type { Pose } from './poses';
import { createBots, type BotFigures } from './bots';
import type { BlobShadows } from './figure';
import { createFx } from './fx';
import { createSquadFigures, type SquadFigures } from './squad';
import type { Mate } from '../sim/squad';
import { createViewModel } from './viewmodel';

export function createCombatView(shadows: BlobShadows) {
  let bots = createBots(shadows);
  let squad = createSquadFigures(shadows);
  const fx = createFx();
  const viewModel = createViewModel();
  let zoom = 1;
  /** The Squad with a captive in its first free place, when she is drawn as a figure. */
  const cast: Mate[] = [];
  function troupe(combat: Combat): readonly Mate[] {
    const captive = combat.mission?.captive;
    if (!captive || !squad.drawsCaptive) return combat.squad;
    let placed = false;
    for (let i = 0; i < combat.squad.length; i++) {
      cast[i] = combat.squad[i];
      if (placed || cast[i].active) continue;
      cast[i] = captive;
      placed = true;
    }
    return cast;
  }
  let listener: ((event: CombatEvent) => void) | undefined;
  return {
    get meshes() {
      return [...bots.meshes, ...squad.meshes, ...fx.meshes];
    },
    /** Draws the Bots as HD 3D figures instead. Call before the view adds the meshes. */
    useBots(figures: BotFigures) {
      bots = figures;
    },
    /** The Classic Squad figures, which HD 3D draws with until its models are read. */
    get squadFigures() {
      return squad;
    },
    /** Draws the Squad as HD 3D figures instead. Call before the view adds the meshes. */
    useSquad(figures: SquadFigures) {
      squad = figures;
    },
    viewModel,
    fx,
    /** HD 3D lights up the world where guns fire and things blow up. */
    listen(heard: (event: CombatEvent) => void) {
      listener = heard;
    },
    /** Turns this frame's events into effects; the caller clears them after sound and HUD read them. */
    events(combat: Combat) {
      fx.from(combat.state.third && !combat.state.scoped);
      const { list, count } = combat.events;
      for (let i = 0; i < count; i++) {
        fx.event(list[i]);
        viewModel.event(list[i]);
        listener?.(list[i]);
      }
    },
    reset() {
      fx.reset();
    },
    /** Moves everything on by `seconds` and returns the magnification the camera should have now. */
    update(combat: Combat, seconds: number, eye: Pose, camera: Pose): number {
      bots.update(combat.bots, seconds, camera);
      squad.update(troupe(combat), seconds, camera);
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
      bots.update(combat.bots, 0);
      squad.update(combat.squad, 0);
      fx.update(combat, 0, 0, 0, 0, 0);
      viewModel.hide();
    },
  };
}

export type CombatView = ReturnType<typeof createCombatView>;
