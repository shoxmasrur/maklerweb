// Rasm yuklash: 1) havola olish, 2) xotiraga to'g'ridan-to'g'ri yuklash, 3) tasdiqlash.
// Tasdiqlashda rasm qayta kodlanadi: GPS va boshqa metama'lumot o'chadi, aniq manzil oshkor bo'lmaydi.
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
import sharp from 'sharp';
import { Access } from '../access/access.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { Storage } from '../storage/storage.js';
import { confirmRequest, parse, uploadRequest } from './input.js';

const MAX_PHOTOS = 30;
const MAX_SIDE = 2560;

@Controller('listings/:listingId/photos')
@UseGuards(AuthGuard)
export class PhotosController {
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
    const { contentType, size } = parse(uploadRequest, body);
    await this.sessions.limit(`upload:${request.userId}`, 100, 3600);
    const key = `uploads/${listingId}/${this.storage.newKey()}`;
    return { key, url: await this.storage.uploadUrl('media', key, contentType, size) };
  }

  @Post()
  async confirm(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.editable(request, listingId);
    await this.hasRoom(listingId);
    const { key } = parse(confirmRequest, body);
    // Faqat shu e'lon uchun berilgan kalit qabul qilinadi.
    const [folder, owner, name, ...rest] = key.split('/');
    if (folder !== 'uploads' || owner !== listingId || !/^[0-9a-f-]{36}$/.test(name ?? '') || rest.length) {
      throw new BadRequestException("Noto'g'ri kalit");
    }

    const original = await this.storage.get('media', key);
    if (!original) throw new BadRequestException('Fayl yuklanmagan');
    let clean: Buffer;
    try {
      // rotate() EXIF burilishini qo'llaydi; natijaga metama'lumot yozilmaydi.
      clean = await sharp(original)
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
    } catch {
      await this.storage.delete('media', key);
      throw new BadRequestException('Fayl rasm emas yoki buzilgan');
    }

    // Yangi kalit: yuklash havolasi hali amal qilsa ham, tozalangan rasmni almashtirib bo'lmaydi.
    const fileKey = `listings/${listingId}/${randomUUID()}.jpg`;
    await this.storage.put('media', fileKey, clean, 'image/jpeg');
    const media = await this.db.media.create({ data: { listingId, type: 'photo', fileKey } });
    await this.storage.delete('media', key);
    await this.remoderate(listingId);
    return { id: media.id, url: await this.storage.downloadUrl('media', fileKey) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Param('id') id: string) {
    await this.editable(request, listingId);
    const media = await this.db.media.findFirst({ where: { id, listingId } });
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
    if ((await this.db.media.count({ where: { listingId, type: 'photo' } })) >= MAX_PHOTOS) {
      throw new ConflictException(`Ko'pi bilan ${MAX_PHOTOS} ta rasm`);
    }
  }
}
