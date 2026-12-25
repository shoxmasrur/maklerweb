import { Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Redis } from 'ioredis';
import { Access, Audit, ModeratorGuard } from './access/access.js';
import { Interviewer } from './ai/interviewer.js';
import { Transcriber } from './ai/transcriber.js';
import { ApplicationsController } from './applications/applications.controller.js';
import { RentalController } from './applications/rental.controller.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard, Sessions } from './auth/session.js';
import { DocumentsController } from './documents/documents.controller.js';
import { ENV, type Env } from './env.js';
import { PrismaClient } from './generated/prisma/client.js';
import { HealthController } from './health.controller.js';
import { ComplaintsController } from './listings/complaints.controller.js';
import { OwnershipController } from './listings/ownership.controller.js';
import { ModerationController } from './moderation/moderation.controller.js';
import { ListingsController } from './listings/listings.controller.js';
import { CatalogController } from './listings/catalog.controller.js';
import { PhotosController } from './listings/photos.controller.js';
import { VideosController } from './listings/videos.controller.js';
import { Storage } from './storage/storage.js';
import { Notifier } from './telegram/notifier.js';
import { WebhookController } from './telegram/webhook.controller.js';

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Redis) private readonly redis: Redis,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AuthController, WebhookController, ListingsController, PhotosController,
        VideosController, CatalogController, OwnershipController, ComplaintsController, ModerationController,
        ApplicationsController, DocumentsController, RentalController],
      providers: [
        Sessions,
        AuthGuard,
        ModeratorGuard,
        Access,
        Audit,
        { provide: Interviewer, useFactory: () => new Interviewer(env.ANTHROPIC_API_KEY) },
        { provide: Notifier, useFactory: () => new Notifier(env.BOT_TOKEN, env.WEB_APP_URL) },
        { provide: Transcriber, useFactory: () => new Transcriber(env.NAI_API_KEY) },
        { provide: ENV, useValue: env },
        { provide: Storage, useFactory: () => new Storage(env) },
        {
          provide: PrismaClient,
          useFactory: () =>
            new PrismaClient({
              adapter: new PrismaPg({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 2000 }),
            }),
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
    await this.db.$disconnect();
    this.redis.disconnect();
    this.storage.close();
  }
}
