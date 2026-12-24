// Uy egasining o'z e'lonlari. Boshqalar uchun ko'rinish (manzilsiz) 3.5 da.
import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Access } from '../access/access.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient, type Listing, type Media } from '../generated/prisma/client.js';
import { Storage } from '../storage/storage.js';
import { createListing, parse, updateListing } from './input.js';

// O'zgarsa, egalik qayta tekshiriladi va faol e'lon qayta moderatsiyaga boradi.
const LOCATION = ['city', 'district', 'mahalla', 'address', 'cadastreNumber'] as const;

@Controller('listings')
@UseGuards(AuthGuard)
export class ListingsController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Access) private readonly access: Access,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  @Post()
  async create(@Req() request: AuthRequest, @Body() body: unknown) {
    const data = parse(createListing, body);
    await this.sessions.limit(`listing:${request.userId}`, 20, 3600);
    const listing = await this.db.listing.create({ data: { ...data, ownerId: request.userId! } });
    return this.view(listing, []);
  }

  @Get('mine')
  async mine(@Req() request: AuthRequest) {
    const listings = await this.db.listing.findMany({
      where: { ownerId: request.userId! },
      include: { media: { where: { type: 'photo' }, orderBy: { id: 'asc' } } },
      orderBy: { id: 'desc' },
      take: 100,
    });
    return Promise.all(listings.map(({ media, ...listing }) => this.view(listing, media)));
  }

  @Get(':id')
  async one(@Req() request: AuthRequest, @Param('id') id: string) {
    const listing = await this.access.ownListing(request.userId!, id);
    const media = await this.db.media.findMany({ where: { listingId: id }, orderBy: { id: 'asc' } });
    const videos = await Promise.all(
      media.filter((m) => m.type === 'video').map(async ({ id, room, fileKey }) => (
        { id, room, url: await this.storage.downloadUrl('media', fileKey) }
      )),
    );
    return { ...(await this.view(listing, media.filter((m) => m.type === 'photo'))), videos };
  }

  @Patch(':id')
  async update(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const listing = await this.access.ownListing(request.userId!, id);
    if (listing.status === 'closed') throw new ConflictException("Yopilgan e'lon o'zgartirilmaydi");
    const data = parse(updateListing, body);
    const moved = LOCATION.some((field) => data[field] !== undefined && data[field] !== listing[field]);
    await this.db.listing.update({
      where: { id },
      data: {
        ...data,
        ...(moved && { ownershipVerifiedAt: null }),
        ...(moved && listing.status === 'active' && { status: 'moderation' }),
      },
    });
    return this.one(request, id);
  }

  @Post(':id/submit')
  @HttpCode(200)
  async submit(@Req() request: AuthRequest, @Param('id') id: string) {
    await this.access.ownListing(request.userId!, id);
    const { count } = await this.db.listing.updateMany({
      where: { id, status: { in: ['draft', 'rejected'] } },
      data: { status: 'moderation', rejectReason: null },
    });
    if (!count) throw new ConflictException("E'lon allaqachon yuborilgan yoki yopilgan");
    return this.one(request, id);
  }

  private async view({ ownerId, ownershipVerifiedAt, price, ...listing }: Listing, media: Media[]) {
    return {
      ...listing,
      price: price.toString(),
      ownershipVerified: ownershipVerifiedAt !== null,
      photos: await Promise.all(
        media.map(async ({ id, fileKey }) => ({ id, url: await this.storage.downloadUrl('media', fileKey) })),
      ),
    };
  }
}
