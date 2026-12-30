/** Look Probe: names the building in the crosshair, through the same raycast the game uses. */
import { EDGE_BUILDING, HIT_TRUNK } from '../world/format';
import type { WorldData } from '../world/world-pack';
import { createWorldQuery } from '../world/world-query';

/** Eye position and unit view direction. */
export interface Sight {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
}

export function createLookProbe(world: WorldData, aim: (out: Sight) => Sight, reach = 350) {
  const query = createWorldQuery(world);
  const heights = new Map(world.buildings.map((b) => [b.id, b.height]));
  const sight: Sight = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  return (): string => {
    const { x, y, z, dx, dy, dz } = aim(sight);
    const hit = query.raycast(x, y, z, dx, dy, dz, reach);
    if (!hit) return 'look: nothing';
    const away = `${hit.distance.toFixed(0)} m away`;
    if (hit.kind === HIT_TRUNK) return `look: tree or pole ${away}`;
    if (hit.kind !== EDGE_BUILDING) return `look: map edge ${away}`;
    if (!hit.building) return `look: cover ${away}`;
    return `look: building ${hit.building}, ${heights.get(hit.building)?.toFixed(1)} m tall, ${away}`;
  };
}
