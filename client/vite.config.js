import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Concurrent Vite instances need separate dependency caches.
  ...(mode.startsWith('multi-user-') ? { cacheDir: `node_modules/.vite-${mode}` } : {}),
  server: { port: 5173, proxy: { '/api': 'http://localhost:5000', '/uploads': 'http://localhost:5000' } },
}));
