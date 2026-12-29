/**
 * The light that surfaces reflect in HD 3D: a golden-hour sky with its sun, warm horizon and brown ground,
 * prefiltered once, and again when the graphics context comes back.
 */
import {
  BackSide,
  Color,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { GOLDEN } from './golden';
import { SUN, SUN_COLOUR } from './sun';

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 horizon;
uniform vec3 zenith;
uniform vec3 ground;
uniform vec3 sunDirection;
uniform vec3 sunColour;
varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  vec3 sky = mix(horizon, zenith, smoothstep(0.0, 0.6, d.y));
  vec3 c = mix(ground, sky, smoothstep(-0.08, 0.06, d.y));
  float s = max(dot(d, sunDirection), 0.0);
  // The disc is brighter than white, so glass and zinc catch a glint of it.
  c += sunColour * (smoothstep(0.996, 0.999, s) * 12.0 + pow(s, 24.0) * 0.6);
  gl_FragColor = vec4(c, 1.0);
}
`;

/** Keeps `scene.environment` up to date with the sky; call once per HD 3D. */
export function lightFromSky(renderer: WebGLRenderer, scenes: readonly Scene[]) {
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      horizon: { value: new Color(GOLDEN.horizon) },
      zenith: { value: new Color(GOLDEN.zenith) },
      ground: { value: new Color(0x7a5a40) },
      sunDirection: { value: SUN },
      sunColour: { value: new Color(SUN_COLOUR) },
    },
    side: BackSide,
    depthWrite: false,
  });
  const sphere = new Mesh(new SphereGeometry(10, 32, 16), material);
  const sky = new Scene();
  sky.add(sphere);
  let target: WebGLRenderTarget | undefined;
  const bake = () => {
    const generator = new PMREMGenerator(renderer);
    target?.dispose();
    target = generator.fromScene(sky, 0, 0.1, 100);
    generator.dispose();
    for (const scene of scenes) scene.environment = target.texture;
  };
  bake();
  // Runs after Three.js has set the context up again, which it did when it was added first.
  renderer.domElement.addEventListener('webglcontextrestored', bake);
}
