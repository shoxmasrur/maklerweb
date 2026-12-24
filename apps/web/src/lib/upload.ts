// Fayllarni vaqtinchalik havola orqali yuklaydi; rasm telefonda kichraytiriladi.
import type { Api } from './session';

const MAX_SIDE = 2560;
// Lokal xotira manzili sayt orqali (/s3) ochiladi. Haqiqiy HTTPS S3'da bo'sh qoldiriladi.
const LOCAL_STORAGE = process.env.NEXT_PUBLIC_S3_ORIGIN ?? '';

/** Kichraytirib bo'lmasa (brauzer formatni ochmasa), asl fayl qaytadi. */
async function shrink(file: File): Promise<Blob> {
  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

async function send(api: Api, path: string, blob: Blob, extra: Record<string, string> = {}): Promise<void> {
  const { key, url } = await api<{ key: string; url: string }>(`${path}/upload-url`, {
    method: 'POST',
    body: { contentType: blob.type, size: blob.size },
  });
  const target = LOCAL_STORAGE ? url.replace(LOCAL_STORAGE, '/s3') : url;
  const response = await fetch(target, { method: 'PUT', body: blob, headers: { 'content-type': blob.type } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await api(path, { method: 'POST', body: { key, ...extra } });
}

export async function uploadPhoto(api: Api, listingId: string, file: File): Promise<void> {
  await send(api, `/listings/${listingId}/photos`, await shrink(file));
}

export async function uploadVideo(api: Api, listingId: string, file: File, room: string): Promise<void> {
  // Ba'zi telefonlar tur bermaydi: nomidan aniqlanadi. Mazmunni server tekshiradi.
  const type = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime' : 'video/mp4');
  await send(api, `/listings/${listingId}/videos`, new Blob([file], { type }), { room });
}
