// Egalik (kadastr) hujjati. Ixtiyoriy; yuklansa, faqat moderator ochadi.
import { BadRequestException, Body, ConflictException, Controller, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Access } from '../access/access.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { Storage } from '../storage/storage.js';
import { confirmRequest, documentUploadRequest, parse } from './input.js';

const MAX_DOCUMENTS = 5;

/** Turi mijoz aytganidan emas, faylning birinchi baytlaridan aniqlanadi. */
function detect(file: Uint8Array): { type: string; extension: string } | null {
  const head = Buffer.from(file.subarray(0, 12)).toString('latin1');
  if (head.startsWith('%PDF-')) return { type: 'application/pdf', extension: 'pdf' };
  if (head.startsWith('\xff\xd8\xff')) return { type: 'image/jpeg', extension: 'jpg' };
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return { type: 'image/png', extension: 'png' };
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return { type: 'image/webp', extension: 'webp' };
  return null;
}

@Controller('listings/:listingId/ownership-documents')
@UseGuards(AuthGuard)
export class OwnershipController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Access) private readonly access: Access,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  @Post('upload-url')
  async uploadUrl(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.check(request, listingId);
    const { contentType, size } = parse(documentUploadRequest, body);
    await this.sessions.limit(`upload:${request.userId}`, 100, 3600);
    const key = `uploads/${listingId}/${this.storage.newKey()}`;
    return { key, url: await this.storage.uploadUrl('documents', key, contentType, size) };
  }

  @Post()
  async confirm(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.check(request, listingId);
    const { key } = parse(confirmRequest, body);
    const [folder, owner, name, ...rest] = key.split('/');
    if (folder !== 'uploads' || owner !== listingId || !/^[0-9a-f-]{36}$/.test(name ?? '') || rest.length) {
      throw new BadRequestException("Noto'g'ri kalit");
    }
    const file = await this.storage.get('documents', key);
    if (!file) throw new BadRequestException('Fayl yuklanmagan');
    const kind = detect(file);
    if (!kind) {
      await this.storage.delete('documents', key);
      throw new BadRequestException('Faqat PDF yoki rasm');
    }
    // Yangi kalit: yuklash havolasi bilan tekshirilgan faylni almashtirib bo'lmaydi.
    const fileKey = `ownership/${listingId}/${randomUUID()}.${kind.extension}`;
    await this.storage.put('documents', fileKey, file, kind.type);
    const document = await this.db.ownershipDocument.create({ data: { listingId, fileKey } });
    await this.storage.delete('documents', key);
    return { id: document.id, status: document.status };
  }

  private async check(request: AuthRequest, listingId: string): Promise<void> {
    const listing = await this.access.ownListing(request.userId!, listingId);
    if (listing.status === 'closed') throw new ConflictException("Yopilgan e'lon o'zgartirilmaydi");
    if ((await this.db.ownershipDocument.count({ where: { listingId } })) >= MAX_DOCUMENTS) {
      throw new ConflictException(`Ko'pi bilan ${MAX_DOCUMENTS} ta hujjat`);
    }
  }
}
