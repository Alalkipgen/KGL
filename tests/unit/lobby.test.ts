import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACROSS,
  HEAD,
  HEADROOM,
  LENS,
  STAGE,
  lobbyAspect,
  lobbyCamera,
  lobbyFigure,
} from '../../src/render/lobby';

/** Where a spot at this height over the figure lands, each from 0 at the left or top edge. */
function seen(aspect: number, height: number, seconds = 0) {
  const pose = lobbyCamera(aspect, seconds, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
  const camera = new PerspectiveCamera(LENS, aspect, 0.1, 100);
  camera.rotation.order = 'YXZ';
  camera.position.set(pose.x, pose.y, pose.z);
  camera.rotation.set(pose.pitch, pose.yaw, 0);
  camera.updateMatrixWorld();
  const at = new Vector3(STAGE.x, height, STAGE.z).project(camera);
  return { x: (at.x + 1) / 2, y: (1 - at.y) / 2 };
}

describe('the Home Lobby camera', () => {
  it('puts the figure left of centre with headroom on phone screens', () => {
    for (const aspect of [915 / 412, 800 / 360, 16 / 9]) {
      const head = seen(aspect, HEAD);
      expect(head.x).toBeGreaterThan(0.37);
      expect(head.x).toBeLessThan(0.43);
      expect(head.x).toBeCloseTo(ACROSS, 1);
      expect(head.y).toBeGreaterThan(HEADROOM - 0.015);
      expect(head.y).toBeLessThan(HEADROOM + 0.015);
      // The whole figure is on the screen.
      expect(seen(aspect, 0).y).toBeLessThan(1);
    }
  });

  it('centres the figure on an upright screen', () => {
    expect(seen(400 / 800, HEAD).x).toBeCloseTo(0.5, 2);
    expect(seen(400 / 800, 0).y).toBeLessThan(1);
  });

  it('stays in front of the figure as it drifts', () => {
    const figure = lobbyFigure();
    const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    for (let seconds = 0; seconds < 60; seconds += 5) {
      const camera = lobbyCamera(2.2, seconds, out);
      const ahead =
        -Math.sin(figure.yaw) * (camera.x - figure.x) - Math.cos(figure.yaw) * (camera.z - figure.z);
      expect(ahead).toBeGreaterThan(3);
    }
  });
});

describe('the Home Lobby guards', () => {
  afterEach(() => {
    vi.doUnmock('../../src/sim/weapons');
    vi.resetModules();
  });

  it('frames nothing while the screen measures nothing, as during a rotation', () => {
    for (const [width, height] of [
      [0, 412],
      [915, 0],
      [0, 0],
      [-1, 412],
    ]) {
      expect(lobbyAspect(width, height)).toBeUndefined();
    }
    expect(lobbyAspect(915, 412)).toBeCloseTo(915 / 412);
  });

  it("puts a Weapon in the figure's hands, even were the rifle renamed", async () => {
    expect(lobbyFigure().weapon).toBeGreaterThanOrEqual(0);
    vi.resetModules();
    vi.doMock('../../src/sim/weapons', () => ({ WEAPONS: [{ name: 'Pistol' }] }));
    const renamed = await import('../../src/render/lobby');
    expect(renamed.lobbyFigure().weapon).toBe(0);
  });
});
