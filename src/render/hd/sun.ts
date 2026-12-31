/** The golden-hour sun from the west-south-west, the cool sky's bounce, and a shadow map following the view. */
import {
  DirectionalLight,
  HemisphereLight,
  Vector3,
  type InstancedMesh,
  type Object3D,
  type PerspectiveCamera,
} from 'three';

/** Towards the sun, 28° up. Lit walls face west and south, and streets get long shadows. */
export const SUN = new Vector3(-0.94, 0.53, 0.34).normalize();
export const SUN_COLOUR = 0xffc680;
export const SKY_FILL = 0x7faee8;
export const GROUND_BOUNCE = 0x5c4632;
/** Half the side of the ground the shadow map covers, metres. */
export const SHADOW_HALF = 32;
const MAP_SIZE = 2048;
/** Metres the covered square sits ahead of the camera, where the player looks. */
const AHEAD = 16;
const BACK = 70;

/** Has the shadow pass draw only the first `count` instances of `mesh`. */
export function castFirst(mesh: InstancedMesh) {
  const casters = { count: 0, drawn: 0 };
  mesh.onBeforeShadow = () => {
    casters.drawn = mesh.count;
    mesh.count = casters.count;
  };
  mesh.onAfterShadow = () => {
    mesh.count = casters.drawn;
  };
  return casters;
}

export function createSun() {
  const sun = new DirectionalLight(SUN_COLOUR, 3.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(MAP_SIZE, MAP_SIZE);
  const box = sun.shadow.camera;
  box.left = box.bottom = -SHADOW_HALF;
  box.right = box.top = SHADOW_HALF;
  box.near = 1;
  box.far = BACK * 2;
  // Layer 1 holds the shadow casters that only the shadow map draws.
  box.layers.enable(1);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.04;
  const sky = new HemisphereLight(SKY_FILL, GROUND_BOUNCE, 0.8);

  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), SUN).normalize();
  const up = new Vector3().crossVectors(SUN, right);
  const centre = new Vector3();
  const forward = new Vector3();
  const texel = (SHADOW_HALF * 2) / MAP_SIZE;
  /** Where the covered square's middle lies across the light. */
  let across = 0;
  let along = 0;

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
      across = x;
      along = y;
      centre.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(SUN, z);
      sun.target.position.copy(centre);
      sun.position.copy(centre).addScaledVector(SUN, BACK);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();
      return centre;
    },
    /** Whether a sphere at (x, y, z) can fall inside the shadow map, so is worth drawing into it. */
    reaches(x: number, y: number, z: number, radius: number): boolean {
      const reach = SHADOW_HALF + radius;
      return (
        Math.abs(x * right.x + z * right.z - across) < reach && Math.abs(x * up.x + y * up.y + z * up.z - along) < reach
      );
    },
  };
}
