import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built assets are served from a GitHub Pages project subpath; on Vercel (which
// sets VERCEL=1 while building) and in the dev server they sit at the root.
// Code resolves data URLs through import.meta.env.BASE_URL.
const onVercel = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VERCEL;

export default defineConfig(({ command }) => ({
  base: command === 'build' && !onVercel ? '/emission-inventory-dashboard/' : '/',
  plugins: [react()],
  worker: { format: 'es' },
  server: { port: 5173 }
}));
