import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const base = process.env.GITHUB_ACTIONS ? '/kdcut/' : '/'

const PRODUCTION_CSP =
  "default-src 'self'; connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'"

const DEV_CSP =
  "default-src 'self'; connect-src 'self' blob: data: ws: wss:; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'"

export default defineConfig({
  base,
  plugins: [
    {
      name: 'kdcut-csp',
      transformIndexHtml(html, ctx) {
        const policy = ctx.server ? DEV_CSP : PRODUCTION_CSP
        return html.replace(
          /content="default-src 'self';[^"]*"/,
          `content="${policy}"`,
        )
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'sample-demo.webm', 'theme-boot.js'],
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
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,webmanifest,woff2,webm}'],
      },
    }),
  ],
})
