/** A warm afternoon sun from the south-east and the sky's bounce, its shadow map following the view. */
import { DirectionalLight, HemisphereLight, Vector3, type Object3D, type PerspectiveCamera } from 'three';

/** From the same side as the Baked Lighting of Classic. */
const SUN = new Vector3(0.8, 1.15, 0.62).normalize();
/** Half the side of the ground the shadow map covers, metres. */
export const SHADOW_HALF = 28;
const MAP_SIZE = 1024;
/** Metres the covered square sits ahead of the camera, where the player looks. */
const AHEAD = 16;
const BACK = 70;

export function createSun() {
  const sun = new DirectionalLight(0xffdfb8, 2.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(MAP_SIZE, MAP_SIZE);
  const box = sun.shadow.camera;
  box.left = box.bottom = -SHADOW_HALF;
  box.right = box.top = SHADOW_HALF;
  box.near = 1;
  box.far = BACK * 2;
  // Layer 1 holds the shadow casters that only the shadow map draws.
  box.layers.enable(1);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  const sky = new HemisphereLight(0xc3d6ee, 0x97785a, 1.5);

  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), SUN).normalize();
  const up = new Vector3().crossVectors(SUN, right);
  const centre = new Vector3();
  const forward = new Vector3();
  const texel = (SHADOW_HALF * 2) / MAP_SIZE;

  return {
    objects: [sun, sun.target, sky] as Object3D[],
    /** Moves the covered square ahead of the camera, in whole texels so shadow edges never shimmer. */
    follow(camera: PerspectiveCamera): Vector3 {
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      centre.copy(camera.position).addScaledVector(forward, AHEAD);
      centre.y = 0;
      const x = Math.round(centre.dot(right) / texel) * texel;
      const y = Math.round(centre.dot(up) / texel) * texel;
      const z = centre.dot(SUN);
      centre.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(SUN, z);
      sun.target.position.copy(centre);
      sun.position.copy(centre).addScaledVector(SUN, BACK);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();
      return centre;
    },
  };
}