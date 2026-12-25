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
import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import { Access } from '../access/access.js';
import { Interviewer, isForbidden, redact, type Language } from '../ai/interviewer.js';
import { Transcriber } from '../ai/transcriber.js';
import { AuthGuard, Sessions, type AuthRequest } from '../auth/session.js';
import { requiredDocuments } from '../documents/documents.controller.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { parse } from '../listings/input.js';
import { Notifier } from '../telegram/notifier.js';
import { AGREED, from } from './status.js';

const generate = z.strictObject({ text: z.string().trim().min(10).max(2000) });
const approveQuestions = z.strictObject({
  questions: z.array(z.strictObject({
    id: z.string().max(40),
    text: z.string().trim().min(3).max(300),
    proof: z.boolean().optional(), // maqullangach hujjat so'ralsinmi
  })).max(10),
});
const message = z.strictObject({ text: z.string().trim().min(1).max(500).optional() });
const ownerAnswer = z.strictObject({ text: z.string().trim().min(1).max(500) });
const notAgreed = z.strictObject({ movedIn: z.literal(false) });

const FOLLOW_UP_AFTER_MS = 24 * 3600 * 1000;
const CHECK_EVERY_MS = 15 * 60 * 1000;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_TENANT_MESSAGES = 40;

const CHAT = {
  uz: {
    greeting: "Assalomu alaykum! Men AI yordamchiman. Javoblaringiz uy egasiga ko'rsatiladi, qarorni uy egasi qabul qiladi. Uy haqida savolingiz bo'lsa, yozing. Telefon yoki hujjat raqamini yozmang.",
    done: 'Rahmat! Javoblaringiz uy egasiga yuborildi.',
    forwarded: 'Bu savolni uy egasiga yubordim, javobi shu yerga keladi.',
    noQuestions: "Uy haqida savolingiz bo'lsa, yozing.",
    fallback: 'Tushundim.',
  },
  ru: {
    greeting: 'Здравствуйте! Я ИИ-помощник. Ваши ответы увидит владелец, решение принимает он. Если есть вопросы о жилье, напишите. Не пишите номера телефона и документов.',
    done: 'Спасибо! Ваши ответы отправлены владельцу.',
    forwarded: 'Я передал этот вопрос владельцу, ответ придёт сюда.',
    noQuestions: 'Если есть вопросы о жилье, напишите.',
    fallback: 'Понял.',
  },
};

type Scored = { match: 'yes' | 'no' | 'unclear'; note: string; value: string; question: { text: string; order: number } };

/** Baholanmagan arizada (summary yo'q) foiz ko'rsatilmaydi: 0% noto'g'ri tushunilar edi. */
function percent(answers: { match: string }[], summary: string | null): number | null {
  if (!answers.length || summary === null) return null;
  return Math.round((answers.filter((answer) => answer.match === 'yes').length / answers.length) * 100);
}

/** Uy egasiga botda boradigan xabar: foiz, nimasi mos va nimasi mos emas. */
function report(
  place: string,
  name: string,
  summary: string | null,
  answers: Scored[],
  language: Language,
  hasPhone: boolean,
): string {
  const t = language === 'ru'
    ? {
        title: 'Новая заявка', who: 'Кандидат', score: 'Совпадение', of: 'из', yes: '✅ Подходит', no: '❌ Не подходит',
        unclear: '❔ Неясно', answer: 'Ответ', failed: 'ИИ не смог оценить ответы, посмотрите их сами.',
        none: 'Вопросы не утверждены, поэтому совпадение не рассчитано.',
        open: 'Чтобы одобрить или отклонить, откройте приложение и своё объявление.',
        phone: 'Для одобрения сначала поделитесь там номером телефона.',
      }
    : {
        title: 'Yangi ariza', who: 'Nomzod', score: 'Moslik', of: 'dan', yes: '✅ Mos', no: "❌ Mos emas",
        unclear: "❔ Noaniq", answer: 'Javobi', failed: "AI javoblarni baholay olmadi, ularni o'zingiz ko'ring.",
        none: "Savollar tasdiqlanmagani uchun moslik foizi hisoblanmadi.",
        open: "Tasdiqlash yoki rad etish uchun ilovada e'loningizni oching.",
        phone: "Tasdiqlashdan oldin u yerda telefon raqamingizni ulashing.",
      };
  const score = percent(answers, summary);
  const matched = answers.filter((answer) => answer.match === 'yes').length;
  const lines = [`${t.title}: ${place}`, `${t.who}: ${name}`];
  if (score !== null) lines.push(`${t.score}: ${score}% (${answers.length} ${t.of} ${matched})`);
  else lines.push(answers.length ? t.failed : t.none);
  for (const match of ['no', 'unclear', 'yes'] as const) {
    const group = answers.filter((answer) => answer.match === match);
    if (!group.length || score === null) continue;
    lines.push('', `${t[match]}:`);
    for (const { question, value } of group) lines.push(`• ${question.text}`, `  ${t.answer}: ${redact(value)}`);
  }
  if (summary) lines.push('', summary);
  lines.push('', t.open);
  if (!hasPhone) lines.push(t.phone);
  return lines.join('\n');
}

type OpenListing = Prisma.ListingGetPayload<{ include: { owner: true } }>;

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
    @Inject(Transcriber) private readonly stt: Transcriber,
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
        status: { in: AGREED },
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
      await tx.requirement.deleteMany({
        where: { listingId, questions: { every: { answers: { none: {} } } }, documents: { none: {} } },
      });
      for (const [order, item] of items.entries()) {
        await tx.requirement.create({
          data: {
            listingId,
            ownerText: text,
            rule: item.rule,
            needsProof: item.proof !== null,
            proofType: item.proof,
            questions: { create: { text: item.question, order } },
          },
        });
      }
    });
    return { ...(await this.current(listingId)), skipped };
  }

  /** Ovoz so'rov tanasida xom holda keladi (Content-Type: audio/*); faqat matni qaytariladi. */
  @Post('listings/:listingId/questions/voice')
  @HttpCode(200)
  async voice(@Req() request: AuthRequest & IncomingMessage, @Param('listingId') listingId: string) {
    await this.access.ownListing(request.userId!, listingId);
    await this.sessions.limit(`voice:${request.userId}`, 20, 3600);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += (chunk as Buffer).length;
      if (size > MAX_AUDIO_BYTES) throw new BadRequestException('Ovoz juda uzun');
      chunks.push(chunk as Buffer);
    }
    const { locale } = await this.db.user.findUniqueOrThrow({ where: { id: request.userId! } });
    return { text: await this.stt.text(Buffer.concat(chunks), request.headers['content-type'] ?? '', locale) };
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
      for (const [order, { id, text, proof }] of questions.entries()) {
        const { count } = await tx.question.updateMany({
          where: { id, requirement: { listingId } },
          data: { text, order, approvedByOwner: true },
        });
        if (!count) throw new NotFoundException();
        if (proof === undefined) continue;
        // Hujjat nomi yo'q talabga "so'ralsin" qo'yib bo'lmaydi.
        await tx.requirement.updateMany({
          where: { questions: { some: { id } }, proofType: { not: null } },
          data: { needsProof: proof },
        });
      }
    });
    return this.current(listingId);
  }

  // --- Ijarachi ---

  /** Suhbat tarixi. Uy egasining talabi (kutilgan javob) bu yerda ko'rinmaydi. */
  @Get('catalog/:listingId/chat')
  async history(@Req() request: AuthRequest, @Param('listingId') listingId: string) {
    await this.openListing(request.userId!, listingId);
    return this.chat(listingId, request.userId!);
  }

  /** Birinchi chaqiruv suhbatni boshlaydi (ariza ochiladi), keyingilari ijarachining xabari. */
  @Post('catalog/:listingId/chat')
  @HttpCode(200)
  async say(@Req() request: AuthRequest, @Param('listingId') listingId: string, @Body() body: unknown) {
    const tenantId = request.userId!;
    const listing = await this.openListing(tenantId, listingId);
    const { text } = parse(message, body);
    await this.sessions.limit(`chat:${tenantId}`, 60, 3600);
    const { locale } = await this.db.user.findUniqueOrThrow({ where: { id: tenantId } });
    // Ikki marta bosilganda bir xabar ikki marta ishlanmaydi.
    await this.sessions.limit(`chat-turn:${tenantId}:${listingId}`, 1, 2);

    const application = await this.db.application.findUnique({
      where: { listingId_tenantId: { listingId, tenantId } },
      include: { messages: { orderBy: { id: 'asc' } }, answers: true },
    });
    if (!application) await this.start(listing, tenantId, locale);
    else if (text) await this.turn(listing, application, text, locale);
    return this.chat(listingId, tenantId);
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
      owner: AGREED.includes(status) ? { name: listing.owner.name, phone: listing.owner.phone } : null,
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
        messages: { select: { sender: true, text: true }, orderBy: { id: 'asc' } },
        asked: { select: { id: true, text: true, answer: true }, orderBy: { id: 'asc' } },
        documents: { where: { status: { not: 'deleted' } }, select: { id: true, requirementId: true, status: true } },
      },
      orderBy: { id: 'asc' },
    });
    // Hujjatlar faqat maqullangan nomzodda ko'rinadi.
    const proofs = new Map(await Promise.all(applications.map(async ({ id, status, documents }) => {
      const required = AGREED.includes(status) ? await requiredDocuments(this.db, id) : [];
      return [id, required.map(({ id: requirementId, proofType }) => {
        const file = documents.find((document) => document.requirementId === requirementId);
        return { label: proofType, id: file?.id ?? null, seen: file?.status === 'seen' };
      })] as const;
    })));
    return applications
      .map(({ id, status, summary, movedIn, tenant, answers, messages, asked }) => ({
        documents: proofs.get(id)!,
        messages,
        asked,
        id,
        status,
        summary,
        movedIn,
        name: tenant.name,
        percent: percent(answers, summary),
        answers: answers
          .sort((a, b) => a.question.order - b.question.order)
          .map(({ value, match, note, question }) => ({ question: question.text, value, match, note })),
      }))
      // Hamma nomzod ko'rinadi: mos kelmaganlar oxirida.
      .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
  }

  @Post('applications/:id/questions/:questionId')
  @HttpCode(204)
  async answer(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Param('questionId') questionId: string,
    @Body() body: unknown,
  ) {
    const { tenant, listing } = await this.owned(request.userId!, id);
    const { text } = parse(ownerAnswer, body);
    const { count } = await this.db.listingQuestion.updateMany({
      where: { id: questionId, applicationId: id, answer: null },
      data: { answer: text },
    });
    if (!count) throw new ConflictException('Bu savolga javob berilgan');
    await this.db.message.create({ data: { applicationId: id, sender: 'owner', text } });
    await this.bot.send(tenant.telegramId, `${listing.district}, ${listing.mahalla}: uy egasi savolingizga javob berdi:\n${text}`);
  }

  @Post('applications/:id/approve')
  @HttpCode(204)
  async accept(@Req() request: AuthRequest, @Param('id') id: string) {
    const { tenant, listing } = await this.owned(request.userId!, id);
    if (!listing.owner.phone) throw new ConflictException('Avval telefon raqamingizni ulashing');
    const { count } = await this.db.application.updateMany({
      where: { id, status: { in: from('approved') } },
      data: { status: 'approved', approvedAt: new Date() },
    });
    if (!count) throw new ConflictException('Ariza allaqachon hal qilingan');
    const proofs = (await requiredDocuments(this.db, id)).map((requirement) => requirement.proofType);
    const place = `${listing.district}, ${listing.mahalla}`;
    const contact = `${listing.owner.name}, ${listing.owner.phone}`;
    const wanted = proofs.join(', ');
    // Ogohlantirish (REJA 6.1) ijarachining tilida boradi.
    await this.bot.send(
      tenant.telegramId,
      tenant.locale === 'ru'
        ? `Ваша заявка одобрена: ${place}.\nВладелец: ${contact}\nПозвоните и договоритесь о встрече.\n⚠️ Не платите, пока не посмотрите жильё.` +
          (wanted && `\n\nВладелец просит документы: ${wanted}. Загрузите их в приложении.`)
        : `Arizangiz tasdiqlandi: ${place}.\nUy egasi: ${contact}\nQo'ng'iroq qilib uchrashuvni kelishing.\n⚠️ Uyni ko'rmaguncha pul bermang.` +
          (wanted && `\n\nUy egasi hujjat so'raydi: ${wanted}. Ilovada yuklang.`),
    );
  }

  @Post('applications/:id/reject')
  @HttpCode(204)
  async reject(@Req() request: AuthRequest, @Param('id') id: string) {
    const { tenant, listing } = await this.owned(request.userId!, id);
    const { count } = await this.db.application.updateMany({
      where: { id, status: { in: from('rejected') } },
      data: { status: 'rejected' },
    });
    if (!count) throw new ConflictException('Ariza allaqachon hal qilingan');
    await this.bot.send(tenant.telegramId, `${listing.district}, ${listing.mahalla} bo'yicha arizangiz tanlanmadi.`);
  }

  /** "Kelishdingizmi?" savoliga "yo'q" javobi. "Ha" — "Pulni oldim" (rental.controller.ts). */
  @Post('applications/:id/outcome')
  @HttpCode(204)
  async outcome(@Req() request: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    await this.owned(request.userId!, id);
    parse(notAgreed, body);
    const { count } = await this.db.application.updateMany({
      where: { id, status: { in: AGREED }, movedIn: null },
      data: { movedIn: false, status: 'cancelled' },
    });
    if (!count) throw new ConflictException('Bu ariza bo\'yicha javob berilgan');
  }

  private async chat(listingId: string, tenantId: string) {
    const application = await this.db.application.findUnique({
      where: { listingId_tenantId: { listingId, tenantId } },
      select: { status: true, messages: { select: { sender: true, text: true }, orderBy: { id: 'asc' } } },
    });
    return { status: application?.status ?? null, messages: application?.messages ?? [] };
  }

  private async start(listing: OpenListing, tenantId: string, language: Language): Promise<void> {
    const questions = await this.approved(listing.id);
    const t = CHAT[language];
    const first = questions[0]?.text ?? t.noQuestions;
    const { id } = await this.db.application.create({
      data: {
        listingId: listing.id,
        tenantId,
        status: questions.length ? 'new' : 'ready',
        messages: { create: { sender: 'ai', text: `${t.greeting}\n\n${first}` } },
      },
    });
    if (!questions.length) await this.notifyOwner(id);
  }

  private async turn(
    listing: OpenListing,
    application: { id: string; status: string; messages: { sender: 'ai' | 'tenant' | 'owner'; text: string }[]; answers: { questionId: string }[] },
    text: string,
    language: Language,
  ): Promise<void> {
    const { id, status, messages } = application;
    if (status === 'rejected' || status === 'cancelled') throw new ConflictException('Suhbat yopilgan');
    if (messages.filter((m) => m.sender === 'tenant').length >= MAX_TENANT_MESSAGES) {
      throw new ConflictException('Suhbat uzunligi chegaraga yetdi');
    }
    const answered = new Set(application.answers.map((a) => a.questionId));
    const interviewing = status === 'new';
    const pending = interviewing ? (await this.approved(listing.id)).filter((q) => !answered.has(q.id)) : [];
    const known = await this.db.listingQuestion.findMany({
      where: { application: { listingId: listing.id }, answer: { not: null } },
      select: { text: true, answer: true },
      orderBy: { id: 'desc' },
      take: 30,
    });

    // AI javob bermasa, hech narsa saqlanmaydi: ijarachi xabarni qayta yuboradi.
    const result = await this.ai.reply(
      {
        listing: {
          narx: `${listing.price.toString()} ${listing.currency}`,
          xona: listing.rooms,
          tuman: listing.district,
          mahalla: listing.mahalla,
          eng_kam_muddat_oy: listing.minTerm,
          jihozlar: listing.amenities,
        },
        pending: pending.map((q) => q.text),
        ownerLanguage: listing.owner.locale,
        known: known.map((q) => ({ question: q.text, answer: q.answer! })),
        history: [...messages.slice(-20).map((m) => ({ from: m.sender, text: m.text })), { from: 'tenant' as const, text }],
      },
      language,
    );

    const t = CHAT[language];
    const given = new Map(
      result.answers.flatMap(({ id: index, value }) => {
        const question = pending[index];
        return question && value.trim() ? [[question.id, value.trim().slice(0, 500)] as const] : [];
      }),
    );
    const next = pending.find((q) => !given.has(q.id));
    const completed = interviewing && !next;
    const reply = isForbidden(result.reply) ? '' : result.reply.trim();
    const asked = result.ownerQuestion && !isForbidden(result.ownerQuestion) ? result.ownerQuestion.slice(0, 300) : null;
    const parts = [reply, asked ? t.forwarded : '', completed ? t.done : (next?.text ?? '')].filter(Boolean);

    await this.db.$transaction([
      this.db.message.create({ data: { applicationId: id, sender: 'tenant', text } }),
      this.db.message.create({ data: { applicationId: id, sender: 'ai', text: parts.join('\n\n') || t.fallback } }),
      ...[...given].map(([questionId, value]) =>
        this.db.answer.create({ data: { applicationId: id, questionId, value, match: 'unclear' } }),
      ),
      ...(asked ? [this.db.listingQuestion.create({ data: { applicationId: id, text: asked } })] : []),
      // Suhbat davomida uy egasi rad etgan bo'lsa, ariza qayta ochilmaydi.
      ...(completed
        ? [this.db.application.updateMany({ where: { id, status: { in: from('ready') } }, data: { status: 'ready' } })]
        : []),
    ]);

    if (asked) {
      await this.bot.send(
        listing.owner.telegramId,
        `${listing.district}, ${listing.mahalla}: ijarachi savol berdi:\n${asked}\n\nJavobni ilovada e'loningizni ochib yozing.`,
      );
    }
    if (completed) {
      await this.evaluate(id, listing.owner.locale);
      await this.notifyOwner(id);
    }
  }

  private async notifyOwner(applicationId: string): Promise<void> {
    const { tenant, listing, summary, answers } = await this.db.application.findUniqueOrThrow({
      where: { id: applicationId },
      include: {
        tenant: true,
        listing: { include: { owner: true } },
        answers: { include: { question: true }, orderBy: { question: { order: 'asc' } } },
      },
    });
    const { owner } = listing;
    const place = `${listing.district}, ${listing.mahalla}`;
    await this.bot.send(owner.telegramId, report(place, tenant.name, summary, answers, owner.locale, !!owner.phone));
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
      include: { requirement: { select: { rule: true, ownerText: true, needsProof: true, proofType: true } } },
      orderBy: { order: 'asc' },
    });
    const approved = all.filter((question) => question.approvedByOwner);
    const shown = approved.length ? approved : all;
    return {
      ownerText: shown[0]?.requirement.ownerText ?? '',
      questions: shown.map(({ id, text, approvedByOwner, requirement }) => (
        {
          id, text, approved: approvedByOwner, rule: requirement.rule,
          proofType: requirement.proofType, proof: requirement.needsProof,
        }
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
