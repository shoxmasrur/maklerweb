// Ijarachi hujjatlari (FR-09, REJA 5.3-5.5): faqat maqullangan nomzoddan, rozilik bilan.
// Faqat shu e'lon egasi ochadi, har ochilish AuditLog'da, 30 kundan keyin o'chadi.
import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import sharp from 'sharp';
import { Audit } from '../access/access.js';
import { AGREED, from } from '../applications/status.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { MAX_PHOTO_BYTES } from '../listings/input.js';
import { detect } from '../storage/detect.js';
import { Storage } from '../storage/storage.js';
import { Notifier } from '../telegram/notifier.js';

const RETENTION_MS = 30 * 24 * 3600 * 1000;
const CHECK_EVERY_MS = 15 * 60 * 1000;
const MAX_SIDE = 2560;

/** Shu nomzoddan so'raladigan hujjatlar: talab hujjat talab qiladi va javobi "mos emas" emas. */
export function requiredDocuments(db: PrismaClient, applicationId: string) {
  return db.requirement.findMany({
    where: { needsProof: true, questions: { some: { answers: { some: { applicationId, match: { not: 'no' } } } } } },
    select: { id: true, proofType: true },
    orderBy: { id: 'asc' },
  });
}

@Controller()
@UseGuards(AuthGuard)
export class DocumentsController implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Storage) private readonly storage: Storage,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Notifier) private readonly bot: Notifier,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      this.purge().catch((error) => console.error("Hujjat o'chirish:", (error as Error).name));
    }, CHECK_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Ijarachi: nima so'ralgan va nima yuklangan. Maqullanmagan bo'lsa, ro'yxat bo'sh. */
  @Get('applications/:id/documents')
  async list(@Req() request: AuthRequest, @Param('id') id: string) {
    const application = await this.mine(request.userId!, id);
    if (!AGREED.includes(application.status)) return [];
    const uploaded = await this.db.document.findMany({ where: { applicationId: id, status: { not: 'deleted' } } });
    return (await requiredDocuments(this.db, id)).map(({ id: requirementId, proofType }) => ({
      requirementId,
      label: proofType,
      uploaded: uploaded.some((document) => document.requirementId === requirementId),
    }));
  }

  /** Fayl so'rov tanasida xom holda keladi: xotirada egasiz (tasdiqlanmagan) nusxa qolmaydi. */
  @Post('applications/:id/documents/:requirementId')
  @HttpCode(204)
  async upload(
    @Req() request: AuthRequest & IncomingMessage,
    @Param('id') id: string,
    @Param('requirementId') requirementId: string,
    @Query('consent') consent: unknown,
  ) {
    const application = await this.mine(request.userId!, id);
    const { listing, tenant } = application;
    if (application.status !== 'approved' || application.movedIn !== null || listing.status === 'closed') {
      throw new ConflictException('Hozir hujjat qabul qilinmaydi');
    }
    if (consent !== 'true') throw new BadRequestException('Rozilik kerak');
    const required = await requiredDocuments(this.db, id);
    if (!required.some((requirement) => requirement.id === requirementId)) throw new NotFoundException();
    await this.sessions.limit(`document:${request.userId}`, 20, 3600);

    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += (chunk as Buffer).length;
      if (size > MAX_PHOTO_BYTES) throw new BadRequestException('Fayl 10 MB dan katta');
      chunks.push(chunk as Buffer);
    }
    let file: Uint8Array = Buffer.concat(chunks);
    let kind = detect(file);
    if (!kind) throw new BadRequestException('Faqat PDF yoki rasm');
    if (kind.type !== 'application/pdf') {
      try {
        // Qayta kodlash GPS va boshqa metama'lumotni o'chiradi.
        file = await sharp(file)
          .rotate()
          .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
      } catch {
        throw new BadRequestException('Rasm buzilgan');
      }
      kind = { type: 'image/jpeg', extension: 'jpg' };
    }

    const fileKey = `applications/${id}/${randomUUID()}.${kind.extension}`;
    await this.storage.put('documents', fileKey, file, kind.type);
    const old = await this.db.document.findMany({ where: { applicationId: id, requirementId, status: { not: 'deleted' } } });
    await this.db.$transaction(async (tx) => {
      await tx.document.create({ data: { applicationId: id, requirementId, fileKey } });
      await this.audit.record(
        { userId: request.userId!, action: 'document.consent', entityType: 'Application', entityId: id },
        tx,
      );
    });
    for (const document of old) await this.remove(document);

    const uploaded = await this.db.document.findMany({ where: { applicationId: id, status: { not: 'deleted' } } });
    if (required.every((requirement) => uploaded.some((d) => d.requirementId === requirement.id))) {
      await this.bot.send(
        listing.owner.telegramId,
        `${listing.district}, ${listing.mahalla}: ${tenant.name} hujjat yukladi. Ko'rish uchun ilovada e'loningizni oching.`,
      );
    }
  }

  /** Faqat shu e'lon egasi. Hammasi ko'rilgach, ariza "verified" bo'ladi. */
  @Post('documents/:id/open')
  @HttpCode(200)
  async open(@Req() request: AuthRequest, @Param('id') id: string) {
    const document = await this.db.document.findFirst({
      where: {
        id,
        status: { not: 'deleted' },
        application: { status: { in: AGREED }, listing: { ownerId: request.userId! } },
      },
    });
    if (!document) throw new NotFoundException();
    // Avval yozuv, keyin havola: jurnalga tushmagan ochilish bo'lmaydi.
    await this.db.$transaction(async (tx) => {
      await tx.document.update({ where: { id }, data: { status: 'seen' } });
      await this.audit.record(
        { userId: request.userId!, action: 'document.open', entityType: 'Document', entityId: id },
        tx,
      );
    });

    const { applicationId } = document;
    const seen = await this.db.document.findMany({ where: { applicationId, status: 'seen' } });
    const required = await requiredDocuments(this.db, applicationId);
    if (required.every((requirement) => seen.some((d) => d.requirementId === requirement.id))) {
      await this.db.application.updateMany({
        where: { id: applicationId, status: { in: from('verified') } },
        data: { status: 'verified' },
      });
    }
    return { url: await this.storage.downloadUrl('documents', document.fileKey) };
  }

  /** Yakunlangan arizaning hujjatiga muddat qo'yadi, muddati o'tganini o'chiradi. */
  async purge(now = new Date()): Promise<void> {
    await this.db.document.updateMany({
      where: {
        deleteAt: null,
        status: { not: 'deleted' },
        application: {
          OR: [{ status: { in: ['rejected', 'cancelled'] } }, { movedIn: true }, { listing: { status: 'closed' } }],
        },
      },
      data: { deleteAt: new Date(now.getTime() + RETENTION_MS) },
    });
    const due = await this.db.document.findMany({
      where: { status: { not: 'deleted' }, deleteAt: { lte: now } },
      take: 100,
    });
    for (const document of due) await this.remove(document);
  }

  private async remove({ id, fileKey }: { id: string; fileKey: string }): Promise<void> {
    // Avval fayl: o'chmasa, yozuv qoladi va keyingi safar qayta uriniladi.
    await this.storage.delete('documents', fileKey);
    // `updateMany`: yozuv orada o'chirilgan bo'lsa, qolgan hujjatlarni tozalash to'xtab qolmaydi.
    await this.db.document.updateMany({ where: { id }, data: { status: 'deleted' } });
  }

  /** Begona arizaga 404. */
  private async mine(userId: string, id: string) {
    const application = await this.db.application.findFirst({
      where: { id, tenantId: userId },
      include: { tenant: true, listing: { include: { owner: true } } },
    });
    if (!application) throw new NotFoundException();
    return application;
  }
}
