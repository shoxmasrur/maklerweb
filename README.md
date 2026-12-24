# maklerweb

Maklersiz ijara Telegram Mini App (Next.js + NestJS). Ish rejasi: [REJA.md](REJA.md).

## Lokal ishga tushirish

Node 24+, pnpm va Docker kerak.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm db:up
pnpm --filter @ijara/api db:migrate
pnpm test
pnpm --filter @ijara/api storage:init
pnpm --filter @ijara/api start   # http://127.0.0.1:3001/health
pnpm --filter @ijara/web dev     # http://127.0.0.1:3000 (boshqa terminalda)
# Video tekshiruvi uchun serverda ffmpeg va ffprobe o'rnatilgan bo'lishi kerak.
```

Moderator tayinlash:

```bash
pnpm --filter @ijara/api moderator <telegramId>
```
