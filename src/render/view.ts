import {
  Color,
  Fog,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three';
import { pixelRatio, verticalFov } from './view-size';

// Fog and sky share one colour, so the ground fades into the horizon with no hard edge.
const SKY = 0xb8c4cc;
const GROUND = 0x7d7f4b;
const FOG_START = 120;
const FOG_END = 350;
const EYE_HEIGHT = 1.7;
const NEAR = 0.2;

export interface RenderStats {
  calls: number;
  triangles: number;
  width: number;
  height: number;
  pixelRatio: number;
}

/** The Three.js side of the PWA Shell: flat ground under fog and sky. Throws without WebGL2. */
export function createView(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  const scene = new Scene();
  scene.background = new Color(SKY);
  scene.fog = new Fog(SKY, FOG_START, FOG_END);
  const camera = new PerspectiveCamera(60, 1, NEAR, FOG_END);
  camera.position.set(0, EYE_HEIGHT, 0);
  const ground = new Mesh(new PlaneGeometry(800, 800), new MeshBasicMaterial({ color: GROUND }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));

  const render = () => renderer.render(scene, camera);

  return {
    gpu,
    render,
    /** Pixel Cap and FOV. Call on start, resize and rotation only: it reallocates the canvas. */
    resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      renderer.setPixelRatio(pixelRatio(width, height, window.devicePixelRatio));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.fov = verticalFov(camera.aspect);
      camera.updateProjectionMatrix();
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
