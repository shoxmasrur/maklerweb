import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Redis } from 'ioredis';
import { PrismaClient } from './generated/prisma/client.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  @Get()
  async check() {
    const [db, redis] = await Promise.all([
      this.db.$queryRaw`SELECT 1`.then(() => true, () => false),
      this.redis.ping().then(() => true, () => false),
    ]);
    if (!db || !redis) throw new ServiceUnavailableException({ db, redis });
    return { db, redis };
  }
}
