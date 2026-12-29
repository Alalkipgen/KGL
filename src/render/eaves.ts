/**
 * Gives sloped metal roofs a shaded underside, seen under the eaves from the street. It is added as the city
 * loads, so it costs no Render Pack bytes, and it is street detail, drawn only near the camera.
 */
import { BufferAttribute, BufferGeometry } from "three";
import { SURFACE, surfaceCode } from "../world/format";
import type { Piece } from "./detail";

const UNDERSIDE_LIGHT = 0.42;
const METAL_FIRST = surfaceCode(SURFACE.metal);
const METAL_LAST = surfaceCode(SURFACE.metal + 1) - 1;

/**
 * The geometry with a reversed, darker copy of every sloped metal triangle that has no underside yet,
 * each copy one piece of detail at the end of the index.
 */
export function withEaves(source: BufferGeometry): {
  geometry: BufferGeometry;
  pieces: Piece[];
} {
  const position = source.getAttribute("position");
  const colour = source.getAttribute("color");
  const index = source.getIndex()!;
  const code = (i: number) => Math.round(colour.getW(i) * 255);
  const key = (a: number, b: number, c: number) =>
    [a, b, c].sort((x, y) => x - y).join();
  const faces: [number, number, number][] = [];
  const seen = new Map<string, number>();
  for (let i = 0; i + 2 < index.count; i += 3) {
    const face: [number, number, number] = [
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    ];
    const first = code(face[0]);
    if (first < METAL_FIRST || first > METAL_LAST) continue;
    seen.set(key(...face), (seen.get(key(...face)) ?? 0) + 1);
    const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = face.map((v) => [
      position.getX(v),
      position.getY(v),
      position.getZ(v),
    ]);
    const [ux, uy, uz, vx, vy, vz] = [
      bx - ax,
      by - ay,
      bz - az,
      cx - ax,
      cy - ay,
      cz - az,
    ];
    const ny = uz * vx - ux * vz;
    const length = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
    // Facing up and sloped: a roof sheet rather than a wall of corrugated iron.
    if (length && ny / length > 0.25 && ny / length < 0.995) faces.push(face);
  }
  const single = faces.filter((face) => seen.get(key(...face)) === 1);
  if (!single.length) return { geometry: source, pieces: [] };

  const used = [...new Set(single.flat())];
  const total = position.count + used.length;
  const positions = new Float32Array(total * 3);
  const colours = new Uint8Array(total * 4);
  for (let v = 0; v < total; v++) {
    const from = v < position.count ? v : used[v - position.count];
    const shade = v < position.count ? 1 : UNDERSIDE_LIGHT;
    positions.set(
      [position.getX(from), position.getY(from), position.getZ(from)],
      v * 3,
    );
    colours.set(
      [colour.getX(from), colour.getY(from), colour.getZ(from)].map((c) =>
        Math.round(c * 255 * shade),
      ),
      v * 4,
    );
    colours[v * 4 + 3] = code(from);
  }
  const copyOf = new Map(used.map((v, i) => [v, position.count + i]));
  const indices = new Uint32Array(index.count + single.length * 3);
  for (let i = 0; i < index.count; i++) indices[i] = index.getX(i);
  single.forEach(([a, b, c], i) => {
    indices.set(
      [copyOf.get(a)!, copyOf.get(c)!, copyOf.get(b)!],
      index.count + i * 3,
    );
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("color", new BufferAttribute(colours, 4, true));
  geometry.setIndex(new BufferAttribute(indices, 1));
  const pieces = single.map((face) => ({
    x: face.reduce((sum, v) => sum + position.getX(v), 0) / 3,
    z: face.reduce((sum, v) => sum + position.getZ(v), 0) / 3,
    count: 3,
  }));
  return { geometry, pieces };
}
