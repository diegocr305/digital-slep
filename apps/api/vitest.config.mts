import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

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
      DATABASE_URL: 'postgresql://slep_app:dev_app_only@localhost:5433/slep_digital_test?schema=public',
      SESSION_SECRET: 'test-only-secret-0123456789abcdef0123456789',
      IDENTITY_PROVIDER: 'dev',
      SIGNATURE_PROVIDER: 'mock',
      STORAGE_PROVIDER: 'local',
      STORAGE_LOCAL_DIR: './storage-test',
    },
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
