// Ijarachi uchun: faqat faol e'lonlar. Aniq manzil, xarita nuqtasi, kadastr va egasi ko'rsatilmaydi.
import { Controller, Get, Inject, NotFoundException, Param, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthRequest } from '../auth/session.js';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';
import { Storage } from '../storage/storage.js';
import { catalogQuery, parse } from './input.js';

// Ruxsat ro'yxati: bazaga yangi ustun qo'shilsa ham o'zi oshkor bo'lib qolmaydi.
const PUBLIC = {
  id: true,
  ownerId: true,
  city: true,
  district: true,
  mahalla: true,
  price: true,
  currency: true,
  rooms: true,
  minTerm: true,
  amenities: true,
  ownershipVerifiedAt: true,
  media: { select: { id: true, type: true, room: true, fileKey: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.ListingSelect;

type Row = Prisma.ListingGetPayload<{ select: typeof PUBLIC }>;

@Controller('catalog')
@UseGuards(AuthGuard)
export class CatalogController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  @Get()
  async search(@Req() request: AuthRequest, @Query() query: unknown) {
    const { city, district, rooms, maxPrice, currency } = parse(catalogQuery, query);
    const listings = await this.db.listing.findMany({
      where: {
        status: 'active',
        city,
        district,
        // 5 — "5 va undan ko'p".
        rooms: rooms === 5 ? { gte: 5 } : rooms,
        // Narx chegarasi faqat o'z valyutasidagi e'lonlarga qo'llanadi.
        ...(maxPrice && { price: { lte: maxPrice }, currency: currency ?? 'UZS' }),
      },
      select: PUBLIC,
      orderBy: { id: 'desc' },
      take: 50,
    });
    return Promise.all(listings.map(async ({ media, ...listing }) => {
      const photo = media.find((m) => m.type === 'photo');
      return {
        ...this.summary(listing, request.userId!),
        photo: photo ? await this.storage.downloadUrl('media', photo.fileKey) : null,
        videos: media.filter((m) => m.type === 'video').length,
      };
    }));
  }

  @Get(':id')
  async one(@Req() request: AuthRequest, @Param('id') id: string) {
    const found = await this.db.listing.findFirst({ where: { id, status: 'active' }, select: PUBLIC });
    if (!found) throw new NotFoundException();
    const { media, ...listing } = found;
    const files = await Promise.all(
      media.map(async (m) => ({ ...m, url: await this.storage.downloadUrl('media', m.fileKey) })),
    );
    return {
      ...this.summary(listing, request.userId!),
      photos: files.filter((m) => m.type === 'photo').map(({ id, url }) => ({ id, url })),
      videos: files.filter((m) => m.type === 'video').map(({ id, room, url }) => ({ id, room, url })),
    };
  }

  private summary({ ownerId, price, ownershipVerifiedAt, ...listing }: Omit<Row, 'media'>, userId: string) {
    return {
      ...listing,
      price: price.toString(),
      ownershipVerified: ownershipVerifiedAt !== null,
      own: ownerId === userId,
    };
  }
}
