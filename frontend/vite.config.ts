import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { seo } from './seo';
import { execSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';

// In development the Django back end runs on :8000. The API, uploaded game builds (/play)
// and uploaded media are proxied so the site and the games share one origin.
const backend = process.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:8000';
const live = process.env.VITE_LIVE_URL ?? 'http://127.0.0.1:8765';

// Umami website id, from deploy/UMAMI.md (public: it is in the page source). Empty = no analytics on the site.
const umamiId = process.env.UMAMI_WEBSITE_ID ?? '62ee2bac-9503-4120-aabf-4a80b02ff28e';

// When the content search engines read last changed, for the sitemap. Left out if git is not available.
let updated = '';
try {
  updated = execSync('git log -1 --format=%cI -- src/data/portfolio.ts seo.ts index.html', { stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();
} catch {
  /* not a git checkout */
}

export default defineConfig({
  plugins: [react(), seo(umamiId, updated)],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/play': { target: backend, changeOrigin: true },
      '/media': { target: backend, changeOrigin: true },
      // Live pilots relay (python -m live in backend/).
      '/ws': { target: live, ws: true, changeOrigin: true },
    },
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // Libraries change far less often than the site, so they get their own long-cached files.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/[\\/]three[\\/]/.test(id)) return 'three';
          if (/postprocessing/.test(id)) return 'postfx';
          if (/@react-three|three-stdlib|troika|maath|zustand/.test(id)) return 'r3f';
          return 'vendor';
        },
      },
    },
  },
});
