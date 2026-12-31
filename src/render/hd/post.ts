/**
 * HD 3D's last passes. The frame is drawn in linear HDR with multisampling; what is brighter than white,
 * such as the sun, its glints, muzzle flashes, tracers and blasts, is blurred at half and quarter size and
 * added back, and ACES tone mapping brings the whole to the screen.
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';

/** Linear light above this blooms: white walls in the sun stay below it. */
const THRESHOLD = 0.95;
const STRENGTH = 0.35;
const SAMPLES = 4;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Four taps of the full frame into each half-size pixel; only the light above the threshold stays. */
const BRIGHT = /* glsl */ `
uniform sampler2D map;
uniform vec2 offset;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(map, vUv + offset).rgb + texture2D(map, vUv - offset).rgb
    + texture2D(map, vUv + vec2(offset.x, -offset.y)).rgb + texture2D(map, vUv - vec2(offset.x, -offset.y)).rgb;
  // Capped, so one glinting pixel never flares into a large halo.
  c = min(c * 0.25, vec3(6.0));
  float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(c * smoothstep(${THRESHOLD}, ${THRESHOLD + 0.35}, light), 1.0);
}
`;

/** A nine-tap Gaussian in five fetches, along one axis. */
const BLUR = /* glsl */ `
uniform sampler2D map;
uniform vec2 offset;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(map, vUv).rgb * 0.227027;
  c += (texture2D(map, vUv + offset * 1.3846).rgb + texture2D(map, vUv - offset * 1.3846).rgb) * 0.316216;
  c += (texture2D(map, vUv + offset * 3.2308).rgb + texture2D(map, vUv - offset * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`;

const COMPOSITE = /* glsl */ `
uniform sampler2D map;
uniform sampler2D near;
uniform sampler2D wide;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(map, vUv).rgb + (texture2D(near, vUv).rgb + texture2D(wide, vUv).rgb) * ${STRENGTH.toFixed(2)};
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
  new ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });

export function createPost(renderer: WebGLRenderer) {
  const target = (samples = 0) =>
    new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, depthBuffer: samples > 0 });
  const scene = target(SAMPLES);
  const [half, halfTurn, quarter, quarterTurn] = [target(), target(), target(), target()];
  const triangle = new BufferGeometry();
  triangle.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const bright = pass(BRIGHT, { map: { value: scene.texture }, offset: { value: new Vector2() } });
  const blur = pass(BLUR, { map: { value: null }, offset: { value: new Vector2() } });
  const composite = pass(COMPOSITE, {
    map: { value: scene.texture },
    near: { value: half.texture },
    wide: { value: quarterTurn.texture },
  });
  const quad = new Mesh(triangle, bright);
  quad.frustumCulled = false;
  const camera = new OrthographicCamera();
  const size = new Vector2();
  let width = 0;
  let height = 0;

  const resize = () => {
    width = size.x;
    height = size.y;
    scene.setSize(width, height);
    const [hw, hh] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
    half.setSize(hw, hh);
    halfTurn.setSize(hw, hh);
    const [qw, qh] = [Math.max(1, width >> 2), Math.max(1, height >> 2)];
    quarter.setSize(qw, qh);
    quarterTurn.setSize(qw, qh);
    bright.uniforms.offset.value.set(0.5 / width, 0.5 / height);
  };

  const draw = (material: ShaderMaterial, to: WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(quad, camera);
  };
  const smear = (from: Texture, to: WebGLRenderTarget, x: number, y: number) => {
    blur.uniforms.map.value = from;
    blur.uniforms.offset.value.set(x / to.width, y / to.height);
    draw(blur, to);
  };

  return {
    /** Draws the frame that `paint` draws, then the bloom and the tone mapping onto the screen. */
    render(paint: () => void) {
      renderer.getDrawingBufferSize(size);
      if (size.x !== width || size.y !== height) resize();
      renderer.setRenderTarget(scene);
      paint();
      draw(bright, half);
      smear(half.texture, halfTurn, 1, 0);
      smear(halfTurn.texture, half, 0, 1);
      smear(half.texture, quarter, 1, 0);
      smear(quarter.texture, quarterTurn, 0, 1);
      draw(composite, null);
    },
    /** `compile` must build for the render target before its first await, as `precompile` does. */
    warm(compile: () => Promise<void>) {
      renderer.setRenderTarget(scene);
      const ready = compile();
      renderer.setRenderTarget(null);
      return ready;
    },
  };
}
