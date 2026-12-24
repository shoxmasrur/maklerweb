import { createHash, randomBytes } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Redis } from 'ioredis';

export const SESSION_SECONDS = 24 * 60 * 60;

// Redis'da tokenning o'zi emas, xeshi saqlanadi.
const sessionKey = (token: string) => `session:${createHash('sha256').update(token).digest('hex')}`;

export type AuthRequest = { headers: { authorization?: string }; userId?: string };

@Injectable()
export class Sessions {
  constructor(@Inject(Redis) private readonly redis: Redis) {}

  async create(userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.redis.set(sessionKey(token), userId, 'EX', SESSION_SECONDS);
    return token;
  }

  userId(token: string): Promise<string | null> {
    return this.redis.get(sessionKey(token));
  }

  /** Belgilangan oynada `max` tadan ko'p urinish bo'lsa 429. */
  async limit(name: string, max: number, windowSeconds: number): Promise<void> {
    const key = `limit:${name}`;
    const result = await this.redis.multi().incr(key).expire(key, windowSeconds, 'NX').exec();
    const count = Number(result?.[0]?.[1]);
    if (!(count <= max)) throw new HttpException("Juda ko'p urinish, birozdan keyin qayta urining", 429);
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(Sessions) private readonly sessions: Sessions) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    const userId = scheme === 'Bearer' && token ? await this.sessions.userId(token) : null;
    if (!userId) throw new UnauthorizedException();
    request.userId = userId;
    return true;
  }
}
