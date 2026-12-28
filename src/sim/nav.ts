/**
 * Bot paths on the Road Graph: each node's distance to the player over clear edges, so a Bot only has to
 * walk to the neighbour that is closer. All arrays are made once.
 */
import type { WorldData } from '../world/world-pack';
import type { WorldQuery } from '../world/world-query';

type Roads = WorldData['roads'];

export function createNav(roads: Roads, query: Pick<WorldQuery, 'raycast'>) {
  const nodes = roads.x.length;
  // Neighbours of node i are link[first[i]] to link[first[i + 1] - 1].
  const degree = new Int32Array(nodes + 1);
  for (let e = 0; e < roads.a.length; e++) {
    if (roads.blocked[e]) continue;
    degree[roads.a[e]]++;
    degree[roads.b[e]]++;
  }
  const first = new Int32Array(nodes + 1);
  for (let i = 0; i < nodes; i++) first[i + 1] = first[i] + degree[i];
  const link = new Int32Array(first[nodes]);
  const cost = new Float32Array(first[nodes]);
  const filled = new Int32Array(nodes);
  for (let e = 0; e < roads.a.length; e++) {
    if (roads.blocked[e]) continue;
    const [a, b] = [roads.a[e], roads.b[e]];
    link[first[a] + filled[a]] = b;
    cost[first[a] + filled[a]++] = roads.length[e];
    link[first[b] + filled[b]] = a;
    cost[first[b] + filled[b]++] = roads.length[e];
  }

  const distance = new Float32Array(nodes).fill(Infinity);
  // A binary heap of nodes by distance; a node may be in it more than once.
  const heap = new Int32Array(link.length + 1);
  const key = new Float32Array(link.length + 1);
  let size = 0;

  function push(node: number, value: number) {
    let i = size++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (key[up] <= value) break;
      heap[i] = heap[up];
      key[i] = key[up];
      i = up;
    }
    heap[i] = node;
    key[i] = value;
  }

  function pop(): number {
    const node = heap[0];
    const value = key[--size];
    const last = heap[size];
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && key[child + 1] < key[child]) child++;
      if (key[child] >= value) break;
      heap[i] = heap[child];
      key[i] = key[child];
      i = child;
    }
    heap[i] = last;
    key[i] = value;
    return node;
  }

  /** The node nearest to (x, z) that no wall hides from it, else the nearest of all. */
  function nearest(x: number, z: number): number {
    let best = -1;
    let bestAway = Infinity;
    let seen = -1;
    let seenAway = Infinity;
    for (let node = 0; node < nodes; node++) {
      if (first[node + 1] === first[node]) continue;
      const away = (roads.x[node] - x) ** 2 + (roads.z[node] - z) ** 2;
      if (away < bestAway) [best, bestAway] = [node, away];
      if (away >= seenAway || away > 60 * 60) continue;
      const length = Math.sqrt(away);
      if (length > 0.1 && query.raycast(x, 0.5, z, roads.x[node] - x, 0, roads.z[node] - z, length)) continue;
      seen = node;
      seenAway = away;
    }
    return seen >= 0 ? seen : best;
  }

  return {
    nodes,
    distance,
    nearest,
    /** Recomputes `distance` from the node nearest to (x, z). */
    target(x: number, z: number) {
      distance.fill(Infinity);
      const from = nearest(x, z);
      if (from < 0) return;
      size = 0;
      distance[from] = 0;
      push(from, 0);
      while (size) {
        const value = key[0];
        const node = pop();
        if (value > distance[node]) continue;
        for (let i = first[node]; i < first[node + 1]; i++) {
          const to = link[i];
          const next = value + cost[i];
          if (next >= distance[to]) continue;
          distance[to] = next;
          push(to, distance[to]);
        }
      }
    },
    /** The neighbour of `node` closest to the player, or `node` itself at the end. */
    closer(node: number): number {
      let best = node;
      for (let i = first[node]; i < first[node + 1]; i++)
        if (distance[link[i]] < distance[best]) best = link[i];
      return best;
    },
    /** A neighbour picked by `roll` in [0, 1), to get round whatever holds a Bot up. */
    any(node: number, roll: number): number {
      const count = first[node + 1] - first[node];
      return count ? link[first[node] + Math.floor(roll * count)] : node;
    },
    linked: (node: number) => first[node + 1] > first[node],
  };
}

export type Nav = ReturnType<typeof createNav>;
