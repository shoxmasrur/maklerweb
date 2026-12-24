// Kvartira videosi (bitta, hamma xonalar bo'ylab): 1) havola olish, 2) xotiraga to'g'ridan-to'g'ri yuklash, 3) tekshirish va tozalash.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Access } from '../access/access.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { Storage } from '../storage/storage.js';
import { parse, videoConfirmRequest, videoUploadRequest } from './input.js';
import { checkVideo, cleanVideo } from './video.js';

const MAX_VIDEOS = 1;

@Controller('listings/:listingId/videos')
@UseGuards(AuthGuard)
export class VideosController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Access) private readonly access: Access,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  @Post('upload-url')
  async uploadUrl(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.editable(request, listingId);
    await this.hasRoom(listingId);
    const { contentType, size } = parse(videoUploadRequest, body);
    await this.sessions.limit(`video:${request.userId}`, 30, 3600);
    const key = `uploads/${listingId}/${this.storage.newKey()}`;
    return { key, url: await this.storage.uploadUrl('media', key, contentType, size) };
  }

  @Post()
  async confirm(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.editable(request, listingId);
    await this.hasRoom(listingId);
    const { key } = parse(videoConfirmRequest, body);
    const [folder, owner, name, ...rest] = key.split('/');
    if (folder !== 'uploads' || owner !== listingId || !/^[0-9a-f-]{36}$/.test(name ?? '') || rest.length) {
      throw new BadRequestException("Noto'g'ri kalit");
    }

    const directory = await mkdtemp(join(tmpdir(), 'video-'));
    try {
      const original = join(directory, 'asl');
      const clean = join(directory, 'toza.mp4');
      if (!(await this.storage.download('media', key, original))) throw new BadRequestException('Fayl yuklanmagan');
      const problem = await checkVideo(original);
      if (problem) {
        await this.storage.delete('media', key);
        throw new BadRequestException(problem);
      }
      await cleanVideo(original, clean);

      const fileKey = `listings/${listingId}/${randomUUID()}.mp4`;
      await this.storage.putFile('media', fileKey, clean, 'video/mp4');
      const media = await this.db.media.create({ data: { listingId, type: 'video', fileKey } });
      await this.storage.delete('media', key);
      await this.remoderate(listingId);
      return { id: media.id, url: await this.storage.downloadUrl('media', fileKey) };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Param('id') id: string) {
    await this.editable(request, listingId);
    const media = await this.db.media.findFirst({ where: { id, listingId, type: 'video' } });
    if (!media) throw new NotFoundException();
    await this.db.media.delete({ where: { id: media.id } });
    await this.storage.delete('media', media.fileKey);
  }

  /** Yangi fayl moderatorga ko'rinishi kerak; tekshiruvdagi e'lonning `version`i ham yangilanadi. */
  private async remoderate(listingId: string): Promise<void> {
    await this.db.listing.updateMany({
      where: { id: listingId, status: { in: ['active', 'moderation'] } },
      data: { status: 'moderation' },
    });
  }

  private async editable(request: AuthRequest, listingId: string): Promise<void> {
    const listing = await this.access.ownListing(request.userId!, listingId);
    if (listing.status === 'closed') throw new ConflictException("Yopilgan e'lon o'zgartirilmaydi");
  }

  private async hasRoom(listingId: string): Promise<void> {
    if ((await this.db.media.count({ where: { listingId, type: 'video' } })) >= MAX_VIDEOS) {
      throw new ConflictException("Video allaqachon bor: avval uni o'chiring");
    }
  }
}
