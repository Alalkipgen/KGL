/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Shown in the Debug HUD and Credits Screen, so a phone report names the build it ran.
  define: { __APP_COMMIT__: JSON.stringify(process.env.KGL_COMMIT?.slice(0, 7) ?? 'dev') },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/unit/**/*.test.ts'] },
  plugins: [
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
        globPatterns: ['**/*.{js,css,html,svg,png,webp,glb,bin,json,woff2}'],
        // Cloudflare Pages redirects 404.html, and it is only ever needed from the network. The HD Pack
        // is downloaded only by those who choose HD 3D.
        globIgnores: ['404.html', 'ci/**', 'hd-pack/**'],
        navigateFallbackDenylist: [/^\/ci\//],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
});
