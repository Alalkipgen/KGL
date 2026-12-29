import { BufferAttribute, BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { createDetail, DETAIL_DISTANCE } from "../../src/render/detail.ts";
import { withEaves } from "../../src/render/eaves.ts";
import { SURFACE, surfaceCode } from "../../src/world/format.ts";

/** A fixed triangle, then one detail triangle at x = 0 and one far to the east. */
function chunk() {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(27), 3),
  );
  geometry.setIndex(
    new BufferAttribute(Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]), 1),
  );
  return geometry;
}
const pieces = [
  { x: 0, z: 0, count: 3 },
  { x: DETAIL_DISTANCE * 3, z: 0, count: 3 },
];
const drawn = (geometry: BufferGeometry) =>
  [...geometry.getIndex()!.array].slice(0, geometry.drawRange.count);

describe("Street detail", () => {
  it("draws the fixed part and only the detail near the camera", () => {
    const geometry = chunk();
    const detail = createDetail([[{ geometry }, pieces]]);
    detail.update(0, 0);
    expect(drawn(geometry)).toEqual([0, 1, 2, 3, 4, 5]);
    detail.update(DETAIL_DISTANCE * 3, 0);
    expect(drawn(geometry)).toEqual([0, 1, 2, 6, 7, 8]);
    detail.update(0, DETAIL_DISTANCE * 10);
    expect(drawn(geometry)).toEqual([0, 1, 2]);
    detail.update(0, 0);
    expect(drawn(geometry)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("Eaves", () => {
  it("adds a darker underside below a sloped metal roof, as detail", () => {
    const roof = new BufferGeometry();
    const code = surfaceCode(SURFACE.metal);
    roof.setAttribute(
      "position",
      new BufferAttribute(Float32Array.from([0, 3, 0, 0, 3, 6, 3, 4, 0]), 3),
    );
    roof.setAttribute(
      "color",
      new BufferAttribute(
        Uint8Array.from([
          200,
          200,
          200,
          code,
          200,
          200,
          200,
          code,
          200,
          200,
          200,
          code,
        ]),
        4,
        true,
      ),
    );
    roof.setIndex([0, 1, 2]);
    const { geometry, pieces } = withEaves(roof);
    expect(pieces).toEqual([{ x: 1, z: 2, count: 3 }]);
    expect(geometry.getIndex()!.count).toBe(6);
    expect(geometry.getAttribute("color").getX(3)).toBeLessThan(
      geometry.getAttribute("color").getX(0),
    );
  });
});
