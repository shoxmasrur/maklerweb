import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEnv } from '../src/env.js';

const ok = {
  DATABASE_URL: 'postgresql://u:p@localhost/db',
  REDIS_URL: 'redis://localhost',
  BOT_TOKEN: '1:test',
  WEBHOOK_SECRET: 'test-webhook-secret',
};

test("to'g'ri sozlama", () => {
  assert.equal(readEnv(ok).PORT, 3001);
});

test("yetishmagan va noto'g'ri qiymatlar birga aytiladi, parol ko'rsatilmaydi", () => {
  assert.throws(
    () => readEnv({ DATABASE_URL: 'http://u:maxfiy@x', PORT: 'abc' }),
    (error: Error) =>
      ['PORT', 'DATABASE_URL', 'REDIS_URL', 'BOT_TOKEN', 'WEBHOOK_SECRET'].every((name) => error.message.includes(name)) &&
      !error.message.includes('maxfiy'),
  );
});
