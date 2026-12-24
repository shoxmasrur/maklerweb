// Moderator: e'lon, egalik va shikoyatlarni tekshiradi (FR-12). Nomzod tanlashga aralashmaydi.
import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Audit, ModeratorGuard } from '../access/access.js';
import { AuthGuard, type AuthRequest } from '../auth/session.js';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';
import { parse } from '../listings/input.js';
import { Storage } from '../storage/storage.js';

// `version`: moderator ko'rgan holat. Egasi orada o'zgartirgan bo'lsa, qaror o'tmaydi.
const version = z.iso.datetime();
const approve = z.strictObject({ version });
const reject = z.strictObject({ version, reason: z.string().trim().min(3).max(500) });
const ownership = z.strictObject({ version, verified: z.boolean() });
const verdict = z.strictObject({ status: z.enum(['resolved', 'dismissed']), closeListing: z.boolean().optional() });

@Controller('moderation')
@UseGuards(AuthGuard, ModeratorGuard)
export class ModerationController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  @Get('listings')
  async queue() {
    const listings = await this.db.listing.findMany({
      where: { status: 'moderation' },
      include: {
        owner: { select: { name: true, phone: true } },
        media: { orderBy: { id: 'asc' } },
        ownershipDocuments: { select: { id: true, status: true, createdAt: true }, orderBy: { id: 'asc' } },
      },
      orderBy: { updatedAt: 'asc' },
      take: 50,
    });
    return Promise.all(
      listings.map(async ({ media, ownerId, price, updatedAt, ...listing }) => ({
        ...listing,
        price: price.toString(),
        version: updatedAt.toISOString(),
        photos: await Promise.all(
          media.filter((m) => m.type === 'photo').map((m) => this.storage.downloadUrl('media', m.fileKey)),
        ),
        videos: await Promise.all(
          media.filter((m) => m.type === 'video')
            .map(async (m) => ({ room: m.room, url: await this.storage.downloadUrl('media', m.fileKey) })),
        ),
      })),
    );
  }

  @Post('listings/:id/approve')
  @HttpCode(204)
  async approve(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(approve, body);
    await this.decide(request, id, input.version, 'listing.approve', { status: 'active', rejectReason: null });
  }

  @Post('listings/:id/reject')
  @HttpCode(204)
  async reject(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(reject, body);
    await this.decide(request, id, input.version, 'listing.reject', { status: 'rejected', rejectReason: input.reason });
  }

  @Post('listings/:id/ownership')
  @HttpCode(204)
  async ownership(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(ownership, body);
    if (input.verified) {
      const listing = await this.db.listing.findUnique({
        where: { id },
        select: { cadastreNumber: true, ownershipDocuments: { select: { status: true } } },
      });
      // Ochib ko'rilmagan hujjat bilan egalik tasdiqlanmaydi.
      if (!listing?.cadastreNumber || !listing.ownershipDocuments.some((d) => d.status === 'seen')) {
        throw new ConflictException("Kadastr raqami va ko'rilgan hujjat kerak");
      }
    }
    await this.decide(
      request,
      id,
      input.version,
      input.verified ? 'ownership.verify' : 'ownership.revoke',
      { ownershipVerifiedAt: input.verified ? new Date() : null },
      {},
    );
  }

  @Post('ownership/:id/open')
  @HttpCode(200)
  async open(@Req() request: AuthRequest, @Param('id') id: string) {
    const document = await this.db.ownershipDocument.findUnique({ where: { id } });
    if (!document || document.status === 'deleted') throw new NotFoundException();
    // Avval yozuv, keyin havola: jurnalga tushmagan ochilish bo'lmaydi.
    await this.db.$transaction(async (tx) => {
      await tx.ownershipDocument.update({ where: { id }, data: { status: 'seen' } });
      await this.audit.record(
        { userId: request.userId!, action: 'document.open', entityType: 'OwnershipDocument', entityId: id },
        tx,
      );
    });
    return { url: await this.storage.downloadUrl('documents', document.fileKey) };
  }

  @Get('complaints')
  complaints() {
    return this.db.complaint.findMany({
      where: { status: 'open' },
      include: { listing: { select: { id: true, address: true, status: true } } },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  }

  @Post('complaints/:id')
  @HttpCode(204)
  async resolve(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const { status, closeListing } = parse(verdict, body);
    await this.db.$transaction(async (tx) => {
      const complaint = await tx.complaint.findUnique({ where: { id } });
      if (!complaint) throw new NotFoundException();
      const { count } = await tx.complaint.updateMany({ where: { id, status: 'open' }, data: { status } });
      if (!count) throw new ConflictException('Shikoyat allaqachon yopilgan');
      const userId = request.userId!;
      await this.audit.record({ userId, action: `complaint.${status}`, entityType: 'Complaint', entityId: id }, tx);
      if (closeListing && status === 'resolved') {
        await tx.listing.update({ where: { id: complaint.listingId }, data: { status: 'closed' } });
        await this.audit.record(
          { userId, action: 'listing.close', entityType: 'Listing', entityId: complaint.listingId },
          tx,
        );
      }
    });
  }

  private async decide(
    request: AuthRequest,
    id: string,
    seen: string,
    action: string,
    data: Prisma.ListingUpdateManyMutationInput,
    where: Prisma.ListingWhereInput = { status: 'moderation' },
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.listing.updateMany({ where: { ...where, id, updatedAt: new Date(seen) }, data });
      if (!count) throw new ConflictException("E'lon o'zgargan yoki navbatda emas, qayta oching");
      await this.audit.record({ userId: request.userId!, action, entityType: 'Listing', entityId: id }, tx);
    });
  }
}
