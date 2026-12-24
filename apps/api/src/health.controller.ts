import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Redis } from 'ioredis';
import pg from 'pg';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(pg.Pool) private readonly db: pg.Pool,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  @Get()
  async check() {
    const [db, redis] = await Promise.all([
      this.db.query('SELECT 1').then(() => true, () => false),
      this.redis.ping().then(() => true, () => false),
    ]);
    if (!db || !redis) throw new ServiceUnavailableException({ db, redis });
    return { db, redis };
  }
}
