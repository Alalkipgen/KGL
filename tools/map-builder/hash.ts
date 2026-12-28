/** Stable 32-bit ids from positions, so ids survive data refreshes and never depend on order. */

export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Hash of the position rounded to 0.1 m; never 0 and never one already in `used`. */
export function positionId(x: number, z: number, used: Set<number>): number {
  const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
  let id = fnv1a(key);
  for (let again = 1; id === 0 || used.has(id); again++) id = fnv1a(`${key}#${again}`);
  used.add(id);
  return id;
}
