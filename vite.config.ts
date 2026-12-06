import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Extra hostnames allowed to reach the development server (comma separated).
// Kept out of source so no environment-specific hostname is committed.
const allowedHosts = (process.env.BAYN_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

// Development has two processes: Vite serves the client with HMR, while
// `wrangler dev` serves the Worker API on 8787. Vite proxies API requests so
// the browser still talks to one origin. Production is the Worker plus assets.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    ...(allowedHosts.length ? { allowedHosts } : {}),
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        // Wrangler's local request URL is the proxy target. Rewrite the
        // browser Origin only in development so the same-origin CSRF guard
        // exercises the real production code path instead of being bypassed.
        configure: (proxy) => {
          proxy.on('proxyReq', (request) => {
            request.setHeader('Origin', 'http://127.0.0.1:8787');
          });
        },
      },
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
