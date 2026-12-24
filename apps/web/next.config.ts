import type { NextConfig } from 'next';

// API shu manzil ostida ochiladi: Telegram uchun bitta HTTPS manzil yetadi, CORS kerak emas.
const api = process.env.API_URL ?? 'http://127.0.0.1:3001';

const config: NextConfig = {
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/:path*` }],
};

export default config;
