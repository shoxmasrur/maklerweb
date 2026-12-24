import { Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';
import type { Env } from './env.js';
import { HealthController } from './health.controller.js';

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(
    @Inject(pg.Pool) private readonly db: pg.Pool,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController],
      providers: [
        {
          provide: pg.Pool,
          useFactory: () => {
            const pool = new pg.Pool({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 2000 });
            // Bo'sh turgan ulanish uzilsa, jarayon yiqilmasin.
            pool.on('error', (error) => console.error('PostgreSQL:', error.message));
            return pool;
          },
        },
        {
          provide: Redis,
          useFactory: () => {
            const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
            redis.on('error', (error) => console.error('Redis:', error.message));
            return redis;
          },
        },
      ],
    };
  }

  async onApplicationShutdown() {
    await this.db.end();
    this.redis.disconnect();
  }
}
