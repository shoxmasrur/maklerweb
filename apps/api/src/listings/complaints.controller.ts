import { Body, Controller, HttpCode, Inject, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { complaintRequest, parse } from './input.js';

@Controller('listings/:listingId/complaints')
@UseGuards(AuthGuard)
export class ComplaintsController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Post()
  @HttpCode(201)
  async create(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    const { reason } = parse(complaintRequest, body);
    await this.sessions.limit(`complaint:${request.userId}`, 10, 3600);
    // Faqat faol, begona e'londan shikoyat qilinadi.
    const listing = await this.db.listing.findFirst({
      where: { id: listingId, status: 'active', NOT: { ownerId: request.userId! } },
      select: { id: true },
    });
    if (!listing) throw new NotFoundException();
    const reporterId = request.userId!;
    // Bitta odamning ochiq shikoyati takrorlanmaydi.
    const open = await this.db.complaint.findFirst({ where: { listingId, reporterId, status: 'open' } });
    const { id } = open ?? (await this.db.complaint.create({ data: { listingId, reporterId, reason } }));
    return { id };
  }
}
