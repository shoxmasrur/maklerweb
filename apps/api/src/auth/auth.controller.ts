import { Body, Controller, Get, HttpCode, Inject, Patch, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ENV, type Env } from '../env.js';
import { PrismaClient, type User } from '../generated/prisma/client.js';
import { z } from 'zod';
import { parse } from '../listings/input.js';
import { verifyInitData } from './init-data.js';
import { AuthGuard, Sessions, type AuthRequest } from './session.js';

// Foydalanuvchi o'zi faqat tilni o'zgartiradi; rol va telefon bu yerdan o'zgarmaydi.
const preferences = z.strictObject({ locale: z.enum(['uz', 'ru']) });

// telegramId (BigInt) va ichki maydonlar javobga chiqmaydi.
const profile = ({ id, name, phone, role, locale }: User) => ({ id, name, phone, role, locale });

@Controller()
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Post('auth/telegram')
  @HttpCode(200)
  async login(@Body() body: { initData?: unknown } | undefined) {
    const initData = body?.initData;
    const telegram = typeof initData === 'string' ? verifyInitData(initData, this.env.BOT_TOKEN) : null;
    if (!telegram) throw new UnauthorizedException();
    // Limit IP bo'yicha emas: proxy ortida hamma bitta manzildan keladi va bir kishi hammani to'sib qo'yardi.
    // Imzosiz so'rov bazaga ham, Redis'ga ham yetib bormaydi.
    await this.sessions.limit(`auth:${telegram.id}`, 30, 60);

    const user = await this.db.user.upsert({
      where: { telegramId: BigInt(telegram.id) },
      create: {
        telegramId: BigInt(telegram.id),
        name: telegram.name,
        locale: telegram.languageCode === 'ru' ? 'ru' : 'uz',
      },
      update: { name: telegram.name },
    });
    return { token: await this.sessions.create(user.id), user: profile(user) };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@Req() request: AuthRequest) {
    const user = await this.db.user.findUnique({ where: { id: request.userId! } });
    if (!user) throw new UnauthorizedException();
    return profile(user);
  }

  @Patch('me')
  @UseGuards(AuthGuard)
  async update(@Req() request: AuthRequest, @Body() body: unknown) {
    const data = parse(preferences, body);
    return profile(await this.db.user.update({ where: { id: request.userId! }, data }));
  }
}
