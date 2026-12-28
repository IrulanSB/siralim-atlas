import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: {
    // Routes are lazy-loaded into small chunks; the off-main-thread optimizer worker
    // (~860 kB) and the Home shell chunk (~655 kB) are the only ones above 500 kB.
    chunkSizeWarningLimit: 900,
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      // Registered manually from UpdatePrompt (prompt mode; user-clicked reload only).
      injectRegister: null,
      // Workbox's globPatterns picks up the icons and data shards from dist, so includeAssets is
      // intentionally omitted and manifest icons are not re-added: both duplicated every entry.
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: 'Siralim Atlas — Siralim Ultimate Build Planner',
        short_name: 'Siralim Atlas',
        description: 'Plan Siralim Ultimate builds, compare parties, simulate fights, and browse every creature, trait, spell, relic, perk, and source.',
        lang: 'en',
        dir: 'ltr',
        theme_color: '#0d100d',
        background_color: '#0d100d',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        start_url: './',
        scope: './',
        categories: ['games', 'utilities'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        shortcuts: [
          {
            name: 'Saved & Shared builds',
            short_name: 'Builds',
            description: 'Open saved and owner-approved Shared builds',
            url: './#/',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Codex',
            short_name: 'Codex',
            description: 'Browse creatures, traits, spells, artifacts and reference tables',
            url: './#/codex',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Data ledger',
            short_name: 'Data',
            description: 'Inspect data coverage, sources and known gaps',
            url: './#/codex?tab=data',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }]
          }
        ]
      },
      workbox: {
        // Precache only the app shell + offline data needed by Home/Codex/Numbers.
        globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}'],
        globIgnores: [
          'sprites/**',
          'anim/**',
          'media/tutorial/**',
          '404.html',
          'og-image.png',
          'social-preview.png',
          'apple-touch-icon.png'
        ],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Sprites stay out of the install-time precache (~1,200 files, 2.3 MB) and are
            // filled in on demand as the Codex / workbench display them.
            urlPattern: /\/sprites\/.*\.png$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'atlas-sprites-v1',
              expiration: {
                maxEntries: 2500,
                maxAgeSeconds: 60 * 60 * 24 * 30
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            // Animation atlases stay out of the install-time precache (anim/** is ignored above);
            // the manifest is revalidated in the background and WebP atlases are cached on demand.
            urlPattern: /\/anim\/manifest\.json$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'atlas-anim-manifest-v1',
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 86400
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /\/anim\/[^/]+\.webp$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'atlas-anim-v1',
              expiration: {
                maxEntries: 32,
                maxAgeSeconds: 2592000
              },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      }
    })
  ]
});
