// Yakun (FR-11, REJA 6.2-6.3): "Pulni oldim" → e'lon yopiladi, qolgan nomzodlarga xabar boradi.
// Ilova pulga tegmaydi, faqat uy egasining belgisini qayd qiladi.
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
import { Access } from '../access/access.js';
import { AuthGuard, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { parse } from '../listings/input.js';
import { Notifier } from '../telegram/notifier.js';
import { from } from './status.js';

const DAY = 24 * 3600 * 1000;

// Valyuta so'ralmaydi: e'londagi valyuta olinadi.
const payment = z
  .strictObject({
    amount: z.number().positive().max(999_999_999_999),
    paidAt: z.iso.date(),
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
  })
  .refine((value) => value.periodEnd > value.periodStart, { path: ['periodEnd'] })
  // Bir kunlik zaxira: uy egasining mintaqasida sana serverdagidan oldinroq bo'ladi.
  .refine((value) => Date.parse(value.paidAt) <= Date.now() + DAY, { path: ['paidAt'] });

const TEXT = {
  uz: {
    paid: (place: string, sum: string, period: string) =>
      `${place}: uy egasi pulni olganini belgiladi.\nSumma: ${sum}\nDavr: ${period}`,
    taken: (place: string) => `${place} dagi uy band bo'ldi.`,
  },
  ru: {
    paid: (place: string, sum: string, period: string) =>
      `${place}: владелец отметил, что получил деньги.\nСумма: ${sum}\nПериод: ${period}`,
    taken: (place: string) => `Жильё (${place}) уже занято.`,
  },
};

@Controller()
@UseGuards(AuthGuard)
export class RentalController {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Access) private readonly access: Access,
    @Inject(Notifier) private readonly bot: Notifier,
  ) {}

  @Post('applications/:id/payment')
  @HttpCode(204)
  async pay(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const application = await this.db.application.findFirst({
      where: { id, listing: { ownerId: request.userId! } },
      include: { tenant: true, listing: true },
    });
    if (!application) throw new NotFoundException();
    const { listing, tenant } = application;
    const input = parse(payment, body);

    const others = await this.db.$transaction(async (tx) => {
      // Avval e'lon yopiladi: ikki nomzodga bir vaqtda "pulni oldim" bosib bo'lmaydi.
      const closed = await tx.listing.updateMany({
        where: { id: listing.id, status: { not: 'closed' } },
        data: { status: 'closed' },
      });
      if (!closed.count) throw new ConflictException("E'lon allaqachon yopilgan");
      const { count } = await tx.application.updateMany({
        where: { id, status: { in: from('paid') }, movedIn: null },
        data: { status: 'paid', movedIn: true },
      });
      if (!count) throw new ConflictException('Avval nomzodni tasdiqlang');
      await tx.paymentMark.create({
        data: {
          applicationId: id,
          amount: input.amount,
          currency: listing.currency,
          paidAt: new Date(input.paidAt),
          periodStart: new Date(input.periodStart),
          periodEnd: new Date(input.periodEnd),
        },
      });
      const open = { listingId: listing.id, id: { not: id }, status: { in: from('rejected') } };
      const waiting = await tx.application.findMany({ where: open, include: { tenant: true } });
      await tx.application.updateMany({ where: open, data: { status: 'rejected' } });
      return waiting.map((other) => other.tenant);
    });

    const place = `${listing.district}, ${listing.mahalla}`;
    const sum = `${input.amount} ${listing.currency}`;
    const period = `${input.periodStart} – ${input.periodEnd}`;
    await this.bot.send(tenant.telegramId, TEXT[tenant.locale].paid(place, sum, period));
    for (const other of others) await this.bot.send(other.telegramId, TEXT[other.locale].taken(place));
  }

  /** Yopilgan e'lon egasiga: kim bilan va qanday shartda. Shartnoma ma'lumoti shundan olinadi. */
  @Get('listings/:listingId/rental')
  async rental(@Req() request: AuthRequest, @Param('listingId') listingId: string) {
    await this.access.ownListing(request.userId!, listingId);
    const mark = await this.db.paymentMark.findFirst({
      where: { application: { listingId } },
      include: { application: { include: { tenant: { select: { name: true } } } } },
      orderBy: { id: 'desc' },
    });
    if (!mark) return { rental: null };
    const day = (date: Date) => date.toISOString().slice(0, 10);
    return {
      rental: {
        tenant: mark.application.tenant.name,
        amount: mark.amount.toString(),
        currency: mark.currency,
        paidAt: day(mark.paidAt),
        periodStart: day(mark.periodStart),
        periodEnd: day(mark.periodEnd),
      },
    };
  }
}
