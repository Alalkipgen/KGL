import {
  BufferGeometry,
  Camera,
  Color,
  Float32BufferAttribute,
  Fog,
  Frustum,
  Matrix4,
  Mesh,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CORE_HALF } from '../geo/areas';
import { GROUND_COLOUR } from '../world/format';
import type { City } from './city';
import type { CombatView } from './combat-view';
import type { Detail } from './detail';
import { groundMaterial } from './materials';
import type { Pose } from './poses';
import { createSky } from './sky';
import { HORIZONTAL_FOV, pixelRatio, verticalFov } from './view-size';

// Fog and sky share one colour, so the ground fades into the horizon with no hard edge.
const SKY = 0xb8c4cc;
const FOG_START = 120;
const FOG_END = 350;
const NEAR = 0.2;
const MAX_ANISOTROPY = 8;
/** Longest wait for shaders to link: a lost context never reports them ready. */
const COMPILE_LIMIT_MS = 10_000;

/** What HD 3D takes over: it swaps the materials and ground, adds its lights and changes the sky. */
export interface SceneParts {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  sky: Mesh;
  chunks: readonly Mesh[];
  /** The Ground Raster's mesh and the plain ground around it. */
  ground: readonly Mesh[];
}

/** What HD 3D adds to every frame. */
export interface Upgrade {
  /** Runs before the frame is drawn. */
  before: (camera: PerspectiveCamera) => void;
  /** Draws the frame through its own passes, `paint` drawing the world and the Weapon in hand. */
  post: {
    render: (paint: () => void) => void;
    /** Runs `compile` as the frame is drawn, so materials are built for those passes. */
    warm: (compile: () => Promise<void>) => Promise<void>;
  };
}

/** A point on the screen in percent from its top left, or `behind` the camera. */
export interface ScreenPoint {
  x: number;
  y: number;
  behind: boolean;
}

export interface RenderStats {
  calls: number;
  triangles: number;
  width: number;
  height: number;
  pixelRatio: number;
}

/** A flat square of side 2 × half, its UV running 0 to 1 from west to east and north to south. */
function flat(half: number): PlaneGeometry {
  const geometry = new PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return geometry;
}

/** The plain ground beyond the Tamu Core, out to the end of the fog, as a square ring. */
function surround(): Mesh {
  const inner = CORE_HALF;
  const outer = CORE_HALF + FOG_END + 50;
  // Four strips: north and south over the full width, west and east between them.
  const strips = [
    [-outer, -outer, outer, -inner],
    [-outer, inner, outer, outer],
    [-outer, -inner, -inner, inner],
    [inner, -inner, outer, inner],
  ];
  const positions = strips.flatMap(([x0, z0, x1, z1]) => [x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(strips.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)));
  return new Mesh(geometry, groundMaterial({ color: GROUND_COLOUR }));
}

/**
 * Builds every material of `scene` ahead of its first frame. `compileAsync` starts the work at once, in the
 * caller's render target, then waits without blocking while the driver links. Where the GPU cannot link in
 * parallel it would only warn and block the same, so `compile` does the work before returning, as it does
 * should `compileAsync` be missing or throw.
 */
export function precompile(
  renderer: Pick<WebGLRenderer, 'compile'> &
    Partial<Pick<WebGLRenderer, 'compileAsync'>> & { extensions: { has(name: string): boolean } },
  scene: Object3D,
  camera: Camera,
): Promise<void> {
  let linking: Promise<unknown> | undefined;
  if (renderer.extensions.has('KHR_parallel_shader_compile')) {
    try {
      linking = renderer.compileAsync?.(scene, camera);
    } catch (error) {
      console.warn(error);
    }
  }
  if (!linking) {
    renderer.compile(scene, camera);
    return Promise.resolve();
  }
  return new Promise((done) => {
    const limit = setTimeout(done, COMPILE_LIMIT_MS);
    void linking.catch(console.warn).finally(() => {
      clearTimeout(limit);
      done();
    });
  });
}

/**
 * The Three.js side of the game: the city under fog and sky. Throws without WebGL2. `antialias` multisamples
 * the canvas, for a frame drawn straight onto it, as in Classic; HD 3D smooths its own render target, so a
 * multisampled canvas would only cost memory and fill there.
 */
export function createView(canvas: HTMLCanvasElement, antialias: boolean) {
  const renderer = new WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
  const scene = new Scene();
  scene.background = new Color(SKY);
  scene.fog = new Fog(SKY, FOG_START, FOG_END);
  const camera = new PerspectiveCamera(60, 1, NEAR, FOG_END);
  camera.rotation.order = 'YXZ';
  const forward = new Vector3();
  const spot = new Vector3();
  const chunkMeshes: Mesh[] = [];
  const groundMeshes: Mesh[] = [];
  let upgraded: Upgrade | undefined;
  let sky: Mesh | undefined;
  const frustum = new Frustum();
  const clip = new Matrix4();

  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));

  // Chunks are wide and flat, so their bounding spheres reach far behind the camera. A box test on top
  // of Three.js's sphere test drops those.
  const cull = () => {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const mesh of chunkMeshes) mesh.visible = frustum.intersectsBox(mesh.geometry.boundingBox!);
  };
  // The Weapon in hand is a second pass over the city, so it never sinks into a wall.
  let combat: CombatView | undefined;
  let zoom = 1;
  /** A vertical FOV in place of play's, as on the Home Lobby; 0 for play's. */
  let lens = 0;
  renderer.info.autoReset = false;
  let detail: Detail | undefined;
  const paint = () => {
    renderer.render(scene, camera);
    if (!combat?.viewModel.visible) return;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(combat.viewModel.scene, combat.viewModel.camera);
    renderer.autoClear = true;
  };
  const render = () => {
    detail?.update(camera.position.x, camera.position.z);
    cull();
    upgraded?.before(camera);
    renderer.info.reset();
    if (upgraded) upgraded.post.render(paint);
    else paint();
  };
  /** The vertical FOV for the screen's aspect, narrowed by a scope. */
  const fov = () => {
    const half = Math.tan((HORIZONTAL_FOV * Math.PI) / 360) / zoom;
    camera.fov = lens || verticalFov(camera.aspect, (Math.atan(half) * 360) / Math.PI);
    camera.updateProjectionMatrix();
  };

  return {
    gpu,
    /** For HD 3D's loaders, which ask which compressed textures the GPU takes. */
    renderer,
    render,
    anisotropy: Math.min(MAX_ANISOTROPY, renderer.capabilities.getMaxAnisotropy()),
    /** Adds the chunks and the ground. The geometry and the image stay in memory for Context Resume. */
    setCity({ chunks, ground, detail: near }: City) {
      detail = near;
      ground.anisotropy = Math.min(MAX_ANISOTROPY, renderer.capabilities.getMaxAnisotropy());
      groundMeshes.push(new Mesh(flat(CORE_HALF), groundMaterial({ map: ground })), surround());
      chunks.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        object.geometry.computeBoundingBox();
        chunkMeshes.push(object);
      });
      sky = createSky(SKY);
      scene.add(chunks, ...groundMeshes, sky);
      scene.traverse((object) => {
        object.updateMatrix();
        object.matrixAutoUpdate = false;
      });
    },
    setPose({ x, y, z, yaw, pitch, roll = 0 }: Pose) {
      camera.position.set(x, y, z);
      camera.rotation.set(pitch, yaw, roll);
      // Once here, so the many spots projected after need no more.
      camera.updateMatrixWorld();
    },
    /** Magnifies the world, as a scope does. */
    setZoom(to: number) {
      if (to === zoom) return;
      zoom = to;
      fov();
    },
    /** Fixes the vertical FOV in degrees, or with 0 goes back to play's. */
    setLens(degrees: number) {
      if (degrees === lens) return;
      lens = degrees;
      fov();
    },
    /** Adds objects to the city, as the player's own figure. */
    add(...objects: Object3D[]) {
      scene.add(...objects);
    },
    /** Hands the scene to HD 3D. Call once, after `setCity`. */
    upgrade(apply: (parts: SceneParts) => Upgrade) {
      upgraded = apply({ renderer, scene, camera, sky: sky!, chunks: chunkMeshes, ground: groundMeshes });
    },
    /** Adds the Bots, effects and Weapon of Wave Survival. */
    addCombat(view: CombatView) {
      combat = view;
      scene.add(...view.meshes);
      view.viewModel.resize(camera.aspect);
    },
    /** Compiles every material now, so HD 3D does not stall as the first Bots come into view. */
    warm(): Promise<void> {
      const compile = () => precompile(renderer, scene, camera);
      return upgraded ? upgraded.post.warm(compile) : compile();
    },
    /** Three.js's own draw call and triangle counters of the last frame, without a new object. */
    drawn: () => renderer.info.render,
    /** Where (x, y, z) shows on the screen, written into `out`. */
    project(x: number, y: number, z: number, out: ScreenPoint): ScreenPoint {
      spot.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      out.behind = spot.z > -NEAR;
      // Behind the camera only the side it is on counts.
      if (out.behind) {
        out.x = spot.x < 0 ? 0 : 100;
        out.y = 100;
        return out;
      }
      spot.applyMatrix4(camera.projectionMatrix);
      out.x = (spot.x + 1) * 50;
      out.y = (1 - spot.y) * 50;
      return out;
    },
    /** Writes the eye position and the unit view direction, for the Look Probe. */
    aim(out: { x: number; y: number; z: number; dx: number; dy: number; dz: number }) {
      camera.getWorldDirection(forward);
      ({ x: out.x, y: out.y, z: out.z } = camera.position);
      ({ x: out.dx, y: out.dy, z: out.dz } = forward);
      return out;
    },
    /** Pixel Cap and FOV. Call on start, resize and rotation only: it reallocates the canvas. */
    resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      renderer.setPixelRatio(pixelRatio(width, height, window.devicePixelRatio));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      fov();
      combat?.viewModel.resize(camera.aspect);
    },
    stats(): RenderStats {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        width: canvas.width,
        height: canvas.height,
        pixelRatio: renderer.getPixelRatio(),
      };
    },
    /** Draws, then reads one sky pixel and one ground pixel; tests use it to prove a real frame. */
    probe(): number[][] {
      render();
      return [0.9, 0.1].map((up) => {
        const pixel = new Uint8Array(4);
        const y = Math.floor(canvas.height * up);
        gl.readPixels(canvas.width >> 1, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return [...pixel];
      });
    },
    /** Context Resume. Buffers keep their CPU copies, so Three.js re-uploads them after restore. */
    onContextChange(lost: () => void, restored: () => void) {
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        lost();
      });
      canvas.addEventListener('webglcontextrestored', restored);
    },
    loseContext: () => renderer.forceContextLoss(),
    restoreContext: () => renderer.forceContextRestore(),
  };
}

export type View = ReturnType<typeof createView>;
