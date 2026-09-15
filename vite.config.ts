import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built assets are served from a GitHub Pages project subpath; the dev server
// stays at the root. Code resolves data URLs through import.meta.env.BASE_URL.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/emission-inventory-dashboard/' : '/',
  plugins: [react()],
  worker: { format: 'es' },
  server: { port: 5173 }
}));
