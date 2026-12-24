import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { readEnv } from './env.js';

const env = readEnv(process.env);
const app = await NestFactory.create(AppModule.register(env));
app.enableShutdownHooks();
await app.listen(env.PORT, '127.0.0.1');
