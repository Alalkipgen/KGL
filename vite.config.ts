/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Trims what KTX2Loader would bundle but HD 3D never uses: a second copy of its transcoder, read instead from
 * public/basis/, and a Zstandard decoder (34 KB gzipped) for textures that are not Basis Universal, which
 * every one of the HD Pack's is; the transcoder decompresses those itself.
 */
const ktx2Trim: Plugin = {
  name: 'kgl-ktx2-trim',
  enforce: 'pre',
  resolveId(source, importer) {
    return source.endsWith('/libs/zstddec.module.js') && importer?.endsWith('/KTX2Loader.js') ? '\0no-zstd' : undefined;
  },
  load(id) {
    if (id !== '\0no-zstd') return undefined;
    return "export class ZSTDDecoder { init() { throw new Error('Only Basis Universal textures can be read'); } }";
  },
  transform(code, id) {
    if (!id.endsWith('/loaders/KTX2Loader.js')) return undefined;
    const bundled = /new URL\( '\.\.\/libs\/basis\/basis_transcoder\.(?:js|wasm)', import\.meta\.url \)\.toString\(\)/g;
    return { code: code.replace(bundled, "''"), map: null };
  },
};

/**
 * Leaves out of GLTFLoader the extensions no game model uses, about 3 KB gzipped: the extra material kinds,
 * WebP and AVIF textures, lights and GPU instancing. Unlit materials, which models use, always stay. The
 * build fails if nothing matches, so a Three.js update cannot quietly bring them all back, and check-build
 * fails a build whose model needs one left out.
 */
const gltfTrim: Plugin = {
  name: 'kgl-gltf-trim',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/loaders/GLTFLoader.js')) return undefined;
    const unused =
      /this\.register\( function \( parser \) \{\s*return new (?!GLTFMaterialsUnlitExtension\b)(?:GLTFMaterials\w+|GLTFTexture(?:WebP|AVIF)Extension|GLTFLightsExtension|GLTFMeshGpuInstancing)\( parser \);\s*\} \);/g;
    let trimmed = 0;
    const slim = code.replace(unused, () => (trimmed++, ''));
    if (!trimmed) this.error('kgl-gltf-trim matched no extension registration in GLTFLoader.js');
    return { code: slim, map: null };
  },
};

export default defineConfig({
  // Shown in the Debug HUD and Credits Screen, so a phone report names the build it ran.
  define: { __APP_COMMIT__: JSON.stringify(process.env.KGL_COMMIT?.slice(0, 7) ?? 'dev') },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    // Every browser that runs the game preloads modules itself; the polyfill is dead weight.
    modulePreload: { polyfill: false },
  },
  test: { include: ['tests/unit/**/*.test.ts'] },
  plugins: [
    ktx2Trim,
    gltfTrim,
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Kuki Galhang',
        short_name: 'KGL',
        description: 'Offline-first 3D battle game on real Tamu map data.',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#1c1f22',
        theme_color: '#1c1f22',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        // Control the first visit too, so Offline Ready shows without a reload.
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,webp,glb,bin,json,woff2,wasm}'],
        // Cloudflare Pages redirects 404.html, and it is only ever needed from the network. The HD Pack
        // is downloaded only by those who choose HD 3D.
        globIgnores: ['404.html', 'ci/**', 'hd-pack/**'],
        navigateFallbackDenylist: [/^\/ci\//],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
});
