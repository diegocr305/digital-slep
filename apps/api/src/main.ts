import './load-env-file'; // primero: deja disponibles las variables de .env para el resto de los módulos
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnv } from './config/env';

async function bootstrap() {
  const env = loadEnv(); // falla al iniciar si la configuración es inválida
  const app = await NestFactory.create(AppModule);
  configureApp(app, env);
  await app.listen(env.PORT);
}
bootstrap();