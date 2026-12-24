// Ruxsatlar va AuditLog. Har tekshiruv server tomonda, bazadagi joriy holat bo'yicha.
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthRequest } from '../auth/session.js';
import { PrismaClient, type Listing, type Prisma } from '../generated/prisma/client.js';

/** `@UseGuards(AuthGuard, ModeratorGuard)` tartibida ishlatiladi. */
@Injectable()
export class ModeratorGuard implements CanActivate {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { userId } = context.switchToHttp().getRequest<AuthRequest>();
    // `id: undefined` Prisma'da filtrni olib tashlaydi, shuning uchun alohida tekshiriladi.
    const user = userId ? await this.db.user.findUnique({ where: { id: userId }, select: { role: true } }) : null;
    if (user?.role !== 'moderator') throw new ForbiddenException();
    return true;
  }
}

@Injectable()
export class Access {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  /** Begona yoki yo'q e'lon bir xil 404: mavjudligi ham oshkor qilinmaydi. */
  async ownListing(userId: string, listingId: string): Promise<Listing> {
    const listing =
      userId && listingId
        ? await this.db.listing.findFirst({ where: { id: listingId, ownerId: userId } })
        : null;
    if (!listing) throw new NotFoundException();
    return listing;
  }
}

@Injectable()
export class Audit {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  /** `tx` berilsa, yozuv asosiy amal bilan bitta tranzaksiyada bo'ladi. */
  async record(
    entry: { userId: string; action: string; entityType: string; entityId: string },
    tx: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    await tx.auditLog.create({ data: entry });
  }
}
