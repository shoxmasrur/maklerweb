// Xona videosini tekshirish va tozalash (ffprobe, ffmpeg serverda o'rnatilgan bo'lishi kerak).
import { execFile } from 'node:child_process';
import { open } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

// TZ va KIRI cheklovi: 3 daqiqa, 1920×1080 (tik video uchun 1080×1920).
const MAX_SECONDS = 180;
const LIMITS = { long: 1920, short: 1080 };

// Faqat MP4/MOV ochiladi va faqat lokal fayl o'qiladi: begona fayl ffmpeg'ni boshqa manzilga yubora olmaydi.
const INPUT = ['-protocol_whitelist', 'file', '-f', 'mov'];

/** Xato matni; yaroqli bo'lsa `null`. */
export async function checkVideo(path: string): Promise<string | null> {
  const head = Buffer.alloc(8);
  const file = await open(path);
  try {
    await file.read(head, 0, 8, 0);
  } finally {
    await file.close();
  }
  const invalid = 'Fayl video emas yoki buzilgan';
  if (head.toString('latin1', 4) !== 'ftyp') return invalid;

  let info: { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
  try {
    const { stdout } = await run(
      'ffprobe',
      ['-v', 'error', ...INPUT, '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration',
        '-of', 'json', path],
      { timeout: 30_000 },
    );
    info = JSON.parse(stdout);
  } catch {
    return invalid;
  }
  const { width = 0, height = 0 } = info.streams?.[0] ?? {};
  const seconds = Number(info.format?.duration);
  if (!width || !height || !(seconds > 0)) return invalid;
  // Konteyner davomiyligida bir soniyagacha ortiqcha bo'lishi mumkin.
  if (seconds > MAX_SECONDS + 1) return "Video 3 daqiqadan uzun bo'lmasin";
  if (Math.max(width, height) > LIMITS.long || Math.min(width, height) > LIMITS.short) {
    return "Video o'lchami 1920×1080 dan katta bo'lmasin";
  }
  return null;
}

/**
 * Faqat tasvir yo'li ko'chiriladi (qayta kodlanmaydi). GPS va boshqa metama'lumot, ovoz va
 * qo'shimcha ma'lumot yo'llari o'chadi: aniq manzil va uydagi suhbatlar oshkor bo'lmaydi.
 */
export async function cleanVideo(input: string, output: string): Promise<void> {
  await run(
    'ffmpeg',
    ['-v', 'error', '-nostdin', ...INPUT, '-i', input, '-map', '0:v:0', '-c', 'copy', '-map_metadata', '-1',
      '-map_metadata:s', '-1', '-map_chapters', '-1', '-movflags', '+faststart', '-f', 'mp4', '-y', output],
    { timeout: 120_000 },
  );
}
