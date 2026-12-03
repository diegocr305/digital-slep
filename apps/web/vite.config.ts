import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Modo HTTPS local para probar ClaveÚnica sandbox/QA con las Redirect URI registradas
 * (digital-test / digital-qa.slepvalparaiso.gob.cl apuntadas a 127.0.0.1 en el archivo hosts).
 * Se activa con DEV_HTTPS_HOST, DEV_HTTPS_CERT y DEV_HTTPS_KEY. Ver docs/claveunica-certificacion.md.
 */
const httpsHost = process.env.DEV_HTTPS_HOST;
const https = httpsHost
  ? { cert: readFileSync(process.env.DEV_HTTPS_CERT!), key: readFileSync(process.env.DEV_HTTPS_KEY!) }
  : undefined;

// xfwd: envía X-Forwarded-Proto/Host a la API, necesario para la cookie de sesión Secure detrás del proxy.
const target = { target: 'http://localhost:3000', xfwd: true };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // La web consume el código fuente TypeScript de @slep/shared (ESM). El dist CommonJS es para la API.
    alias: { '@slep/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) },
  },
  server: {
    port: httpsHost ? 443 : 5173,
    strictPort: true,
    host: httpsHost ? '127.0.0.1' : 'localhost',
    https,
    allowedHosts: httpsHost ? [httpsHost] : undefined,
    proxy: { '/api': target, '/auth': target },
  },
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/test-setup.ts'] },
});
