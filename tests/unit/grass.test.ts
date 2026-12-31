import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { createGrass } from '../../src/render/hd/grass.ts';
import { outpostPaved, FLAG as OUTPOST_FLAG, START as OUTPOST_START } from '../../src/world/tamu-outpost.ts';
import { policePaved, toWorld, YARD, DRIVE_OUT } from '../../src/world/tamu-police-compound.ts';

/** A ground mask that is open grass everywhere. */
const openGrass = () =>
  ({
    width: 8,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(8 * 8 * 4) }) }),
  }) as unknown as HTMLCanvasElement;

/** The grass placed round (x, z), and where each tuft stands. */
function around({ x, z }: { x: number; z: number }) {
  const grass = createGrass(openGrass(), { value: 0 });
  const camera = new PerspectiveCamera();
  camera.position.set(x, 1.6, z);
  grass.follow(camera);
  const { mesh } = grass;
  const matrices = mesh.instanceMatrix.array;
  const tufts = Array.from({ length: mesh.count }, (_, i) => [matrices[i * 16 + 12], matrices[i * 16 + 14]]);
  return { mesh, tufts };
}

describe('HD grass', () => {
  it.each([
    ['South Checkpoint yard', OUTPOST_FLAG],
    ['approach to the Checkpoint', OUTPOST_START],
    ['Police Station yard', toWorld(0, 0)],
    ['Police Station gate', toWorld(0, YARD.v + DRIVE_OUT)],
  ])('grows none on the paving round the %s, but plenty beyond', (_, spot) => {
    const { tufts } = around(spot);
    expect(tufts.length).toBeGreaterThan(500);
    expect(tufts.filter(([x, z]) => outpostPaved(x, z) || policePaved(x, z))).toEqual([]);
  });

  it('uploads only the tufts it draws', () => {
    const { mesh } = around(toWorld(0, 0));
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: mesh.count * 16 }]);
    expect(mesh.instanceColor!.updateRanges).toEqual([{ start: 0, count: mesh.count * 3 }]);
  });

  it('covers the yards, the drive through the gate and the lockup', () => {
    expect(policePaved(toWorld(-17, -3).x, toWorld(-17, -3).z)).toBe(true);
    expect(policePaved(toWorld(0, YARD.v + 2).x, toWorld(0, YARD.v + 2).z)).toBe(true);
    expect(policePaved(toWorld(10, YARD.v + 2).x, toWorld(10, YARD.v + 2).z)).toBe(false);
  });
});
