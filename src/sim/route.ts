/** The Bench Walk loop: a fixed closed path on the Road Graph, and the steering that follows it. */
import type { WorldData } from '../world/world-pack';
import type { Intent } from './intent';
import type { Actor } from './sim-loop';

type Roads = WorldData['roads'];

/** Corners of the loop in metres East and South of its start: about 500 m, more than 90 s of walking. */
const CORNERS = [
  [-130, 0],
  [-130, 110],
  [0, 110],
  [0, 0],
];
/** A node this close is reached. */
const REACHED = 0.8;
/** Seconds without getting closer before the walk skips to the next node. */
const PATIENCE = 2;
/** Radians per second. */
const TURN_RATE = 3;

/** Shortest distances from `from` over clear edges, and the node before each on the way. */
function paths(roads: Roads, links: [number, number][][], from: number) {
  const distance = new Float64Array(roads.x.length).fill(Infinity);
  const before = new Int32Array(roads.x.length).fill(-1);
  const open = new Set([from]);
  distance[from] = 0;
  while (open.size) {
    let node = -1;
    for (const candidate of open) if (node < 0 || distance[candidate] < distance[node]) node = candidate;
    open.delete(node);
    for (const [to, length] of links[node]) {
      if (distance[node] + length >= distance[to]) continue;
      distance[to] = distance[node] + length;
      before[to] = node;
      open.add(to);
    }
  }
  return { distance, before };
}

/**
 * Node indices of a loop from `start` past the CORNERS and back, each corner taken as the nearest node
 * that can be reached. The first node is not repeated at the end.
 */
export function planRoute(roads: Roads, start: number): number[] {
  const links: [number, number][][] = Array.from({ length: roads.x.length }, () => []);
  for (let e = 0; e < roads.a.length; e++) {
    if (roads.blocked[e]) continue;
    links[roads.a[e]].push([roads.b[e], roads.length[e]]);
    links[roads.b[e]].push([roads.a[e], roads.length[e]]);
  }
  const route = [start];
  let from = start;
  let search = paths(roads, links, from);
  for (const [east, south] of CORNERS) {
    let corner = start;
    let best = Infinity;
    for (let node = 0; node < roads.x.length; node++) {
      if (search.distance[node] === Infinity) continue;
      const away = Math.hypot(roads.x[node] - roads.x[start] - east, roads.z[node] - roads.z[start] - south);
      if (away < best) [corner, best] = [node, away];
    }
    const leg: number[] = [];
    for (let node = corner; node !== from && node >= 0; node = search.before[node]) leg.push(node);
    route.push(...leg.reverse());
    from = corner;
    search = paths(roads, links, from);
  }
  if (route.length > 1 && route[route.length - 1] === start) route.pop();
  return route;
}

/** Writes the Intent that walks an actor round the route. */
export function createAutoWalk(roads: Roads, route: readonly number[]) {
  let next = 1;
  let closest = Infinity;
  let waited = 0;
  return (actor: Actor, seconds: number, intent: Intent) => {
    intent.right = intent.forward = intent.turn = intent.tilt = 0;
    intent.sprint = false;
    const node = route[next % route.length];
    const dx = roads.x[node] - actor.x;
    const dz = roads.z[node] - actor.z;
    const away = Math.hypot(dx, dz);
    waited += seconds;
    if (away < closest - 0.1) [closest, waited] = [away, 0];
    if (away < REACHED || waited > PATIENCE) {
      next++;
      closest = Infinity;
      waited = 0;
      return;
    }
    const wanted = Math.atan2(-dx, -dz) - actor.yaw;
    const off = Math.atan2(Math.sin(wanted), Math.cos(wanted));
    const most = TURN_RATE * seconds;
    intent.turn = Math.max(-most, Math.min(most, off));
    // Turn on the spot at a sharp corner, so the walk keeps to the road.
    intent.forward = Math.abs(off) < 0.6 ? 1 : 0;
  };
}
