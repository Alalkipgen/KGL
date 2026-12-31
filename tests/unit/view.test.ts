import { PerspectiveCamera, Scene, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPost } from '../../src/render/hd/post.ts';
import { precompile } from '../../src/render/view.ts';

const scene = new Scene();
const camera = new PerspectiveCamera();

type Renderer = Parameters<typeof precompile>[0];
const renderer = (compileAsync?: () => Promise<Scene>, parallel = true) => {
  const compile = vi.fn(() => new Set());
  const extensions = { has: (name: string) => parallel && name === 'KHR_parallel_shader_compile' };
  return { compile, compileAsync, extensions } as unknown as Renderer & { compile: typeof compile };
};

describe('shader pre-compilation', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits for compileAsync, without compiling on the main thread as well', async () => {
    let ready = () => {};
    const compileAsync = vi.fn(() => new Promise<Scene>((done) => (ready = () => done(scene))));
    const gpu = renderer(compileAsync);
    let done = false;
    const warmed = precompile(gpu, scene, camera).then(() => (done = true));
    // Started at once, so the caller's render target still applies.
    expect(compileAsync).toHaveBeenCalledWith(scene, camera);
    await Promise.resolve();
    expect(done).toBe(false);
    ready();
    await warmed;
    expect(gpu.compile).not.toHaveBeenCalled();
  });

  it('compiles at once where the GPU cannot link in parallel', async () => {
    const compileAsync = vi.fn(async () => scene);
    const gpu = renderer(compileAsync, false);
    await precompile(gpu, scene, camera);
    expect(gpu.compile).toHaveBeenCalledWith(scene, camera);
    expect(compileAsync).not.toHaveBeenCalled();
  });

  it('falls back to compile where compileAsync is missing', async () => {
    const gpu = renderer();
    const warmed = precompile(gpu, scene, camera);
    expect(gpu.compile).toHaveBeenCalledWith(scene, camera);
    await warmed;
  });

  it('falls back to compile where compileAsync throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const gpu = renderer(() => {
      throw new Error('no parallel compile');
    });
    await precompile(gpu, scene, camera);
    expect(gpu.compile).toHaveBeenCalledWith(scene, camera);
  });

  it('goes on when linking fails or never reports back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await precompile(renderer(() => Promise.reject(new Error('lost'))), scene, camera);
    vi.useFakeTimers();
    let done = false;
    void precompile(renderer(() => new Promise<Scene>(() => {})), scene, camera).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done).toBe(true);
  });

  it('builds for the HD 3D render target, and hands the canvas back at once', async () => {
    let target: WebGLRenderTarget | null = null;
    const post = createPost({
      setRenderTarget: (to: WebGLRenderTarget | null) => (target = to),
    } as unknown as WebGLRenderer);
    let builtFor: unknown;
    const warmed = post.warm(() => {
      builtFor = target;
      return Promise.resolve();
    });
    expect(builtFor).toBeInstanceOf(WebGLRenderTarget);
    expect((builtFor as WebGLRenderTarget).samples).toBe(4);
    expect(target).toBeNull();
    await warmed;
  });
});
