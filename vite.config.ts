import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'child_process';

function autoBuildMetaPlugin() {
  return {
    name: 'auto-build-meta-plugin',
    buildStart() {
      try {
        execSync('node scripts/generate-build-info.cjs', { stdio: 'pipe' });
      } catch (e) {
        console.warn('AutoBuildMetaPlugin notice:', e);
      }
    }
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      autoBuildMetaPlugin(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'worklets/noise-gate-processor.js'],
        useCredentials: true,
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallbackDenylist: [/^\/api\//, /^\/memory(?:\/|$)/, /^\/learning(?:\/|$)/],
          runtimeCaching: [
            {
              urlPattern: /^\/api\//,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^\/memory(?:\/|$)/,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^\/learning(?:\/|$)/,
              handler: 'NetworkOnly',
            },
          ],
        },
        manifest: {
          id: '/',
          name: 'Suhani — Virtual Companion',
          short_name: 'Suhani',
          description: 'Suhani: Your personalized interactive Hindi, Hinglish & English AI voice companion.',
          theme_color: '#0A0C10',
          background_color: '#0A0C10',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        devOptions: {
          enabled: false,
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
        'formdata-polyfill': path.resolve(import.meta.dirname, 'src/empty.ts'),
        'node-fetch': path.resolve(import.meta.dirname, 'src/empty.ts'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
