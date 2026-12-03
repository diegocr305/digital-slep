import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './config/env';

async function bootstrap() {
  // Carga apps/api/.env si existe. No sobrescribe variables ya definidas (en producción vienen del entorno).
  try {
    process.loadEnvFile('.env');
  } catch {
    /* sin archivo .env */
  }
  const env = loadEnv(); // falla al iniciar si la configuración es inválida
  const app = await NestFactory.create(AppModule);
  configureApp(app, env);
  await app.listen(env.PORT);
}
bootstrap();