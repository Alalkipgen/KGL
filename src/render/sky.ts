/**
 * The sky: a gradient with still clouds and two ridges of distant hills, higher to the west. It is drawn
 * after the city at the far plane, so it only fills pixels nothing else covers.
 */
import { BackSide, BoxGeometry, Color, Mesh, ShaderMaterial, Vector3 } from 'three';

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  // Rotation only: the sky never gets closer. z = w puts it on the far plane.
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 horizon;
uniform vec3 zenith;
uniform vec3 cloud;
uniform vec3 farHill;
uniform vec3 nearHill;
uniform vec3 sunDirection;
uniform vec3 sunColour;
varying vec3 vDirection;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float fbm(vec2 p) {
  return 0.5 * noise(p) + 0.3 * noise(p * 2.1) + 0.2 * noise(p * 4.3);
}

void main() {
  vec3 d = normalize(vDirection);
  float e = d.y;
  float pixel = fwidth(e);
  vec3 c = mix(horizon, zenith, smoothstep(0.0, 0.55, e));
  // The sun and its haze, black in Classic.
  float s = max(dot(d, sunDirection), 0.0);
  c += sunColour * (pow(s, 1500.0) * 8.0 + pow(s, 16.0) * 0.3);
  // Heaped clouds, grey underneath. The branches spare phones the noise where nothing shows.
  if (e > 0.03) {
    vec2 p = d.xz / (e + 0.18) * 1.7;
    float cover = fbm(p) + 0.18 * noise(p * 9.0) - 0.09;
    vec3 puff = mix(cloud * 0.72, cloud, smoothstep(0.35, 0.65, fbm(p + 0.25)));
    c = mix(c, puff, smoothstep(0.46, 0.66, cover) * smoothstep(0.03, 0.18, e));
  }
  // Ridges sampled on a circle, so they join up all round. West is -x; none rises above 0.14.
  if (e < 0.15) {
    vec2 around = normalize(d.xz + vec2(1e-5));
    float west = 1.0 - 0.4 * around.x;
    float far = (0.01 + 0.085 * fbm(around * 3.0 + 11.0)) * west;
    float near = (-0.01 + 0.07 * fbm(around * 7.0 + 47.0)) * west;
    c = mix(c, farHill, smoothstep(-pixel, pixel, far - e));
    c = mix(c, nearHill, smoothstep(-pixel, pixel, near - e));
  }
  // Haze: everything at the horizon fades to the fog colour.
  c = mix(horizon, c, smoothstep(-0.005, 0.035, e));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky(fog: number): Mesh {
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      horizon: { value: new Color(fog) },
      zenith: { value: new Color(0x6f97c4) },
      cloud: { value: new Color(0xeef0ee) },
      farHill: { value: new Color(0x8a9fb4) },
      nearHill: { value: new Color(0x6f8690) },
      sunDirection: { value: new Vector3(0, 1, 0) },
      sunColour: { value: new Color(0) },
    },
    side: BackSide,
    depthWrite: false,
  });
  const sky = new Mesh(new BoxGeometry(2, 2, 2), material);
  sky.frustumCulled = false;
  sky.renderOrder = 1;
  return sky;
}
