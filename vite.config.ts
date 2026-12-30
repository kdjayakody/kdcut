import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const base = process.env.GITHUB_ACTIONS ? '/kdcut/' : '/'

export default defineConfig({
  base,
  worker: {
    format: 'es',
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'sample-demo.webm', 'fonts/*.ttf', 'stickers/*.svg', 'sounds/*.wav'],
      manifest: {
        name: 'KDCut',
        short_name: 'KDCut',
        description:
          '100% browser-based, offline-first open-source video editor. No uploads, no watermarks, no subscriptions.',
        theme_color: '#191919',
        background_color: '#191919',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cacheId: 'kdcut',
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,webmanifest,woff2,ttf,wav,webm,txt}'],
        globIgnores: ['**/ort-wasm*.wasm'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
})
