// KIRI Engine API mijozi. Manba: https://docs.kiriengine.app/ (2026-12-24 da o'qilgan).
const BASE = 'https://api.kiriengine.app/api/v1/open';

export const STATUS = { uploading: -1, processing: 0, failed: 1, done: 2, queued: 3, expired: 4 } as const;

export type Entry = {
  apartment: string;
  room: string;
  // 'sending': so'rov yuborilgan, javob olinmagan. Kredit yechilgan bo'lishi mumkin.
  state: 'sending' | 'sent' | 'downloaded' | 'failed';
  serialize?: string;
};
export type State = Record<string, Entry>;

export type Client = { apiKey: string; fetch: typeof fetch };

export class HttpError extends Error {
  status: number;
  constructor(status: number, path: string) {
    super(`KIRI HTTP ${status} (${path})`);
    this.status = status;
  }
}

async function call<T>(client: Client, path: string, init: RequestInit = {}): Promise<T> {
  const res = await client.fetch(`${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${client.apiKey}` },
  });
  if (!res.ok) throw new HttpError(res.status, path);
  const body = (await res.json()) as { code: number; msg: string; data: T };
  if (body.code !== 0) throw new Error(`KIRI xatosi ${body.code}: ${body.msg}`);
  return body.data;
}

/**
 * Har yuborish 1 kredit turadi, shuning uchun bir video ikki marta yuborilmaydi.
 * `save` so'rovdan oldin chaqiriladi: skript uzilib qolsa ham iz qoladi.
 */
export async function submit(
  client: Client,
  state: State,
  key: string,
  meta: { apartment: string; room: string },
  video: Blob,
  save: (state: State) => Promise<void>,
): Promise<string> {
  const old = state[key];
  if (old?.serialize) return old.serialize;
  if (old?.state === 'sending') {
    throw new Error(
      "Bu video avval yuborilgan, lekin javob olinmagan. KIRI kabinetini tekshiring, keyin holat.json dan yozuvni o'chiring.",
    );
  }

  state[key] = { ...meta, state: 'sending' };
  await save(state);

  const form = new FormData();
  form.set('videoFile', video, 'video.mp4');
  form.set('isMesh', '0');
  form.set('isMask', '0');
  let data: { serialize: string };
  try {
    data = await call<{ serialize: string }>(client, '/3dgs/video', { method: 'POST', body: form });
  } catch (error) {
    // 401 (kalit) va 403 (kredit yo'q): so'rov qabul qilinmagan, qayta yuborish xavfsiz.
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      delete state[key];
      await save(state);
    }
    throw error;
  }

  state[key] = { ...meta, state: 'sent', serialize: data.serialize };
  await save(state);
  return data.serialize;
}

export async function getStatus(client: Client, serialize: string): Promise<number> {
  const data = await call<{ status: number }>(client, `/model/getStatus?serialize=${encodeURIComponent(serialize)}`);
  return data.status;
}

/** Havola 60 daqiqa amal qiladi. */
export async function getModelUrl(client: Client, serialize: string): Promise<string> {
  const data = await call<{ modelUrl: string }>(client, `/model/getModelZip?serialize=${encodeURIComponent(serialize)}`);
  return data.modelUrl;
}

/** TZ va KIRI cheklovi: 3 daqiqa, 1920×1080 (vertikal video uchun 1080×1920). */
export function checkVideo(info: { width: number; height: number; seconds: number }): string[] {
  const errors: string[] = [];
  if (!(info.seconds > 0)) errors.push("Video davomiyligi aniqlanmadi");
  if (info.seconds > 180) errors.push(`Video ${Math.round(info.seconds)} s, ko'pi 180 s`);
  const long = Math.max(info.width, info.height);
  const short = Math.min(info.width, info.height);
  if (long > 1920 || short > 1080) errors.push(`O'lcham ${info.width}×${info.height}, ko'pi 1920×1080`);
  return errors;
}
