// Bot webhook'i: Mini App'da "kontaktni ulashish" bosilganda raqam shu yerga xabar bo'lib keladi.
import { timingSafeEqual } from 'node:crypto';
import { Body, Controller, Headers, HttpCode, Inject, Post, UnauthorizedException } from '@nestjs/common';
import { ENV, type Env } from '../env.js';
import { PrismaClient } from '../generated/prisma/client.js';

type Update = {
  message?: {
    from?: { id?: number };
    contact?: { user_id?: number; phone_number?: string };
  };
};

@Controller('telegram')
export class WebhookController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaClient) private readonly db: PrismaClient,
  ) {}

  @Post('webhook')
  @HttpCode(200)
  async update(@Headers('x-telegram-bot-api-secret-token') secret: string | undefined, @Body() body: Update) {
    const expected = Buffer.from(this.env.WEBHOOK_SECRET);
    const actual = Buffer.from(secret ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new UnauthorizedException();

    const from = body?.message?.from?.id;
    const contact = body?.message?.contact;
    // Faqat o'z kontakti: birovning kontaktini yuborish raqamni tasdiqlamaydi.
    if (!from || !contact?.phone_number || contact.user_id !== from) return;

    const telegramId = BigInt(from);
    const phone = `+${contact.phone_number.replace(/\D/g, '')}`;
    const user = await this.db.user.findUnique({ where: { telegramId } });
    if (!user) return;

    // Raqam boshqa akkauntda qolgan bo'lsa (egasi almashgan), oxirgi tasdiqlagan egasi oladi.
    await this.db.$transaction([
      this.db.user.updateMany({ where: { phone, NOT: { id: user.id } }, data: { phone: null } }),
      this.db.user.update({ where: { id: user.id }, data: { phone } }),
    ]);
  }
}
