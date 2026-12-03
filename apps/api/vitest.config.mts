import swc from 'unplugin-swc';
import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Credenciales de la base de pruebas: fuera del repositorio, en apps/api/.env.test (ver .env.test.example).
if (existsSync('.env.test')) process.loadEnvFile('.env.test');
if (!process.env.TEST_DATABASE_URL) throw new Error('Defina TEST_DATABASE_URL en apps/api/.env.test (ver .env.test.example)');

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/**/*.e2e.ts'],
    testTimeout: 30000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      // Fijado explícitamente: las pruebas no deben depender del .env local (Prisma lo carga al importar).
      APP_BASE_URL: 'http://127.0.0.1',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      SESSION_SECRET: 'test-only-secret-0123456789abcdef0123456789',
      IDENTITY_PROVIDER: 'dev',
      SIGNATURE_PROVIDER: 'mock',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: './storage-test',
    },
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
