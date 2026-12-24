// Ariza oqimi: uy egasi savollari → ijarachi javoblari → AI solishtiradi → uy egasi qaror qiladi.
import {
  BadRequestException,
  Body,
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
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Access } from '../access/access.js';
import { Interviewer, isForbidden, type Language } from '../ai/interviewer.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { parse } from '../listings/input.js';
import { Notifier } from '../telegram/notifier.js';

const generate = z.strictObject({ text: z.string().trim().min(10).max(2000) });
const approveQuestions = z.strictObject({
  questions: z.array(z.strictObject({ id: z.string().max(40), text: z.string().trim().min(3).max(300) })).max(10),
});
const apply = z.strictObject({
  answers: z.array(z.strictObject({ questionId: z.string().max(40), value: z.string().trim().min(1).max(500) })).max(10),
});
const movedIn = z.strictObject({ movedIn: z.boolean() });

const WAITING = ['new', 'ready'] as const;
const FOLLOW_UP_AFTER_MS = 24 * 3600 * 1000;
const CHECK_EVERY_MS = 15 * 60 * 1000;

@Controller()
@UseGuards(AuthGuard)
export class ApplicationsController implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Access) private readonly access: Access,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Interviewer) private readonly ai: Interviewer,
    @Inject(Notifier) private readonly bot: Notifier,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      this.followUps().catch((error) => console.error('Eslatma:', (error as Error).name));
    }, CHECK_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Tasdiqdan bir kun keyin uy egasidan natijani bot orqali so'raydi, har ariza uchun bir marta. */
  async followUps(now = new Date()): Promise<void> {
    const due = await this.db.application.findMany({
      where: {
        status: 'approved',
        movedIn: null,
        followUpSentAt: null,
        approvedAt: { lte: new Date(now.getTime() - FOLLOW_UP_AFTER_MS) },
      },
      include: { tenant: true, listing: { include: { owner: true } } },
      take: 50,
    });
    for (const { id, tenant, listing } of due) {
      // Avval belgilanadi: ikki nusxa ishlasa ham xabar takrorlanmaydi.
      const { count } = await this.db.application.updateMany({
        where: { id, followUpSentAt: null },
        data: { followUpSentAt: now },
      });
      if (!count) continue;
      await this.bot.send(
        listing.owner.telegramId,
        `${tenant.name} bilan kelishdingizmi? Uyga odam qo'yildimi?\nIlovada ${listing.district}, ${listing.mahalla} e'loningizni ochib javob bering.`,
      );
    }
  }

  // --- Uy egasi: savollar ---

  @Get('listings/:listingId/questions')
  async questions(@Req() request: AuthRequest, @Param('listingId') listingId: string) {
    await this.access.ownListing(request.userId!, listingId);
    return this.current(listingId);
  }

  @Post('listings/:listingId/questions/generate')
  @HttpCode(200)
  async generate(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.access.ownListing(request.userId!, listingId);
    const { text } = parse(generate, body);
    await this.sessions.limit(`ai-questions:${request.userId}`, 10, 3600);
    const { locale } = await this.db.user.findUniqueOrThrow({ where: { id: request.userId! } });
    const { items, skipped } = await this.ai.questions(text, locale);

    await this.db.$transaction(async (tx) => {
      // Javob berilgan savol o'chmaydi (eski arizalar o'qilishi kerak), faqat o'chirib qo'yiladi.
      await tx.question.updateMany({ where: { requirement: { listingId } }, data: { approvedByOwner: false } });
      await tx.requirement.deleteMany({ where: { listingId, questions: { every: { answers: { none: {} } } } } });
      for (const [order, item] of items.entries()) {
        await tx.requirement.create({
          data: { listingId, ownerText: text, rule: item.rule, questions: { create: { text: item.question, order } } },
        });
      }
    });
    return { ...(await this.current(listingId)), skipped };
  }

  /** Uy egasi tahrirlab tasdiqlaydi: ro'yxatda qolmagan savol ijarachiga berilmaydi. */
  @Put('listings/:listingId/questions')
  async approve(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    await this.access.ownListing(request.userId!, listingId);
    const { questions } = parse(approveQuestions, body);
    if (questions.some((question) => isForbidden(question.text))) {
      throw new BadRequestException("Millat, din, sog'liq va siyosat haqida so'ralmaydi");
    }
    await this.db.$transaction(async (tx) => {
      await tx.question.updateMany({ where: { requirement: { listingId } }, data: { approvedByOwner: false } });
      for (const [order, { id, text }] of questions.entries()) {
        const { count } = await tx.question.updateMany({
          where: { id, requirement: { listingId } },
          data: { text, order, approvedByOwner: true },
        });
        if (!count) throw new NotFoundException();
      }
    });
    return this.current(listingId);
  }

  // --- Ijarachi ---

  /** Faqat savol matni: uy egasining talabi (kutilgan javob) ko'rsatilmaydi. */
  @Get('catalog/:listingId/questions')
  async forTenant(@Req() request: AuthRequest, @Param('listingId') listingId: string) {
    await this.openListing(request.userId!, listingId);
    const applied = await this.db.application.findUnique({
      where: { listingId_tenantId: { listingId, tenantId: request.userId! } },
      select: { status: true },
    });
    const questions = await this.approved(listingId);
    return { applied: applied?.status ?? null, questions: questions.map(({ id, text }) => ({ id, text })) };
  }

  @Post('listings/:listingId/applications')
  async apply(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    const tenantId = request.userId!;
    const listing = await this.openListing(tenantId, listingId);
    const { answers } = parse(apply, body);
    const questions = await this.approved(listingId);
    const given = new Map(answers.map((answer) => [answer.questionId, answer.value]));
    if (given.size !== questions.length || questions.some((question) => !given.has(question.id))) {
      throw new ConflictException("Savollar o'zgargan, qayta oching");
    }
    if (await this.db.application.findUnique({ where: { listingId_tenantId: { listingId, tenantId } } })) {
      throw new ConflictException('Siz bu e\'longa ariza yuborgansiz');
    }
    await this.sessions.limit(`apply:${tenantId}`, 10, 3600);

    // Avval ariza saqlanadi: AI javob bermasa ham yo'qolmaydi, hamma javob "noaniq" bo'lib turadi.
    const application = await this.db.application.create({
      data: {
        listingId,
        tenantId,
        status: 'ready',
        answers: {
          create: questions.map(({ id }) => ({ questionId: id, value: given.get(id)!, match: 'unclear' as const })),
        },
      },
    });
    if (questions.length) await this.evaluate(application.id, listing.owner.locale);
    await this.bot.send(listing.owner.telegramId, `Yangi ariza: ${listing.district}, ${listing.mahalla}. Ilovada ko'ring.`);
    return { id: application.id };
  }

  @Get('applications/mine')
  async mine(@Req() request: AuthRequest) {
    const applications = await this.db.application.findMany({
      where: { tenantId: request.userId! },
      include: { listing: { include: { owner: true } } },
      orderBy: { id: 'desc' },
      take: 50,
    });
    return applications.map(({ id, status, listing }) => ({
      id,
      status,
      district: listing.district,
      mahalla: listing.mahalla,
      price: listing.price.toString(),
      currency: listing.currency,
      // Raqam faqat uy egasi tasdiqlagandan keyin ko'rinadi.
      owner: status === 'approved' ? { name: listing.owner.name, phone: listing.owner.phone } : null,
    }));
  }

  // --- Uy egasi: nomzodlar ---

  @Get('listings/:listingId/applications')
  async candidates(@Req() request: AuthRequest, @Param('listingId') listingId: string) {
    await this.access.ownListing(request.userId!, listingId);
    const applications = await this.db.application.findMany({
      where: { listingId },
      include: {
        tenant: { select: { name: true } },
        answers: { include: { question: { select: { text: true, order: true } } } },
      },
      orderBy: { id: 'asc' },
    });
    return applications
      .map(({ id, status, summary, movedIn, tenant, answers }) => ({
        id,
        status,
        summary,
        movedIn,
        name: tenant.name,
        percent: answers.length
          ? Math.round((answers.filter((answer) => answer.match === 'yes').length / answers.length) * 100)
          : null,
        answers: answers
          .sort((a, b) => a.question.order - b.question.order)
          .map(({ value, match, note, question }) => ({ question: question.text, value, match, note })),
      }))
      // Hamma nomzod ko'rinadi: mos kelmaganlar oxirida.
      .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
  }

  @Post('applications/:id/approve')
  @HttpCode(204)
  async accept(@Req() request: AuthRequest, @Param('id') id: string) {
    const { tenant, listing } = await this.owned(request.userId!, id);
    if (!listing.owner.phone) throw new ConflictException('Avval telefon raqamingizni ulashing');
    const { count } = await this.db.application.updateMany({
      where: { id, status: { in: [...WAITING] } },
      data: { status: 'approved', approvedAt: new Date() },
    });
    if (!count) throw new ConflictException('Ariza allaqachon hal qilingan');
    await this.bot.send(
      tenant.telegramId,
      `Arizangiz tasdiqlandi: ${listing.district}, ${listing.mahalla}.\nUy egasi: ${listing.owner.name}, ${listing.owner.phone}\nQo'ng'iroq qilib uchrashuvni kelishing. Uyni ko'rmaguncha pul bermang.`,
    );
  }

  @Post('applications/:id/reject')
  @HttpCode(204)
  async reject(@Req() request: AuthRequest, @Param('id') id: string) {
    const { tenant, listing } = await this.owned(request.userId!, id);
    const { count } = await this.db.application.updateMany({
      where: { id, status: { in: [...WAITING, 'approved'] } },
      data: { status: 'rejected' },
    });
    if (!count) throw new ConflictException('Ariza allaqachon hal qilingan');
    await this.bot.send(tenant.telegramId, `${listing.district}, ${listing.mahalla} bo'yicha arizangiz tanlanmadi.`);
  }

  /** "Kelishdingizmi, uyga odam qo'yildimi?" savoliga javob. */
  @Post('applications/:id/outcome')
  @HttpCode(204)
  async outcome(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    const { listing } = await this.owned(request.userId!, id);
    const input = parse(movedIn, body);
    const others = await this.db.$transaction(async (tx) => {
      const { count } = await tx.application.updateMany({
        where: { id, status: 'approved', movedIn: null },
        data: { movedIn: input.movedIn, ...(!input.movedIn && { status: 'cancelled' as const }) },
      });
      if (!count) throw new ConflictException('Bu ariza bo\'yicha javob berilgan');
      if (!input.movedIn) return [];
      // Uyga odam qo'yildi: e'lon yopiladi, qolgan nomzodlarga xabar boradi.
      await tx.listing.update({ where: { id: listing.id }, data: { status: 'closed' } });
      const open = { listingId: listing.id, id: { not: id }, status: { in: [...WAITING, 'approved' as const] } };
      const waiting = await tx.application.findMany({ where: open, include: { tenant: true } });
      await tx.application.updateMany({ where: open, data: { status: 'rejected' } });
      return waiting.map((application) => application.tenant.telegramId);
    });
    for (const telegramId of others) {
      await this.bot.send(telegramId, `${listing.district}, ${listing.mahalla} dagi uy band bo'ldi.`);
    }
  }

  private async evaluate(applicationId: string, language: Language): Promise<void> {
    const answers = await this.db.answer.findMany({
      where: { applicationId },
      include: { question: { include: { requirement: true } } },
      orderBy: { question: { order: 'asc' } },
    });
    try {
      const result = await this.ai.evaluate(
        answers.map((a) => ({ rule: a.question.requirement.rule, question: a.question.text, answer: a.value })),
        language,
      );
      await this.db.$transaction([
        ...result.answers.flatMap(({ id, match, note }) => {
          const answer = answers[id];
          return answer ? [this.db.answer.update({ where: { id: answer.id }, data: { match, note } })] : [];
        }),
        this.db.application.update({ where: { id: applicationId }, data: { summary: result.summary } }),
      ]);
    } catch (error) {
      console.error('Baholash:', (error as Error).name);
    }
  }

  private async current(listingId: string) {
    // Tasdiqlangan savollar; hali tasdiqlanmagan bo'lsa, oxirgi qoralama.
    const all = await this.db.question.findMany({
      where: { requirement: { listingId }, OR: [{ approvedByOwner: true }, { answers: { none: {} } }] },
      include: { requirement: { select: { rule: true, ownerText: true } } },
      orderBy: { order: 'asc' },
    });
    const approved = all.filter((question) => question.approvedByOwner);
    const shown = approved.length ? approved : all;
    return {
      ownerText: shown[0]?.requirement.ownerText ?? '',
      questions: shown.map(({ id, text, approvedByOwner, requirement }) => (
        { id, text, approved: approvedByOwner, rule: requirement.rule }
      )),
    };
  }

  private approved(listingId: string) {
    return this.db.question.findMany({
      where: { requirement: { listingId }, approvedByOwner: true },
      orderBy: { order: 'asc' },
    });
  }

  /** Ariza faqat faol, begona e'longa yuboriladi. */
  private async openListing(userId: string, id: string) {
    const listing = await this.db.listing.findFirst({
      where: { id, status: 'active', NOT: { ownerId: userId } },
      include: { owner: true },
    });
    if (!listing) throw new NotFoundException();
    return listing;
  }

  /** Begona arizaga 404: borligi ham bilinmaydi. */
  private async owned(userId: string, id: string) {
    const application = await this.db.application.findFirst({
      where: { id, listing: { ownerId: userId } },
      include: { tenant: true, listing: { include: { owner: true } } },
    });
    if (!application) throw new NotFoundException();
    return application;
  }
}
