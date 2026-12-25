import type { NextConfig } from 'next';

// API shu manzil ostida ochiladi: Telegram uchun bitta HTTPS manzil yetadi, CORS kerak emas.
const api = process.env.API_URL ?? 'http://127.0.0.1:3001';

// Lokal xotira ham shu manzil ostida (/s3). Haqiqiy HTTPS S3 bilan `S3_PROXY=` bo'sh qo'yiladi.
const storage = process.env.S3_PROXY ?? 'http://127.0.0.1:9100';

const config: NextConfig = {
  env: { NEXT_PUBLIC_S3_ORIGIN: storage },
  // Katta video proxy orqali 30 soniyadan (standart) uzoqroq yuklanadi.
  // Standart 10 MB chegarasi videoni kesib qo'yadi. Haqiqiy serverda fayl to'g'ridan-to'g'ri S3'ga boradi.
  experimental: { proxyTimeout: 600_000, proxyClientMaxBodySize: '510mb' },
  // `X-Frame-Options` qo'yilmaydi: Telegram web Mini App'ni iframe ichida ochadi.
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
    ],
  }],
  rewrites: async () => [
    { source: '/api/:path*', destination: `${api}/:path*` },
    ...(storage ? [{ source: '/s3/:path*', destination: `${storage}/:path*` }] : []),
  ],
};

export default config;
