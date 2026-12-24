// Xotira bo'limlarini yaratadi: `pnpm --filter @ijara/api storage:init`
import { readEnv } from '../env.js';
import { BUCKETS, Storage } from './storage.js';

const storage = new Storage(readEnv(process.env));
await storage.createBuckets();
storage.close();
console.log(`Tayyor: ${BUCKETS.join(', ')}`);
