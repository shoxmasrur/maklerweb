// Fayllarni vaqtinchalik havola orqali yuklaydi; rasm telefonda kichraytiriladi.
import type { Api } from './session';

const MAX_SIDE = 2560;
// Lokal xotira manzili sayt orqali (/s3) ochiladi. Haqiqiy HTTPS S3'da bo'sh qoldiriladi.
const LOCAL_STORAGE = process.env.NEXT_PUBLIC_S3_ORIGIN ?? '';

/** Lokal xotira havolasi sayt manzili orqali ochiladi. */
export const viaSite = (url: string) => (LOCAL_STORAGE ? url.replace(LOCAL_STORAGE, '/s3') : url);

/** Faylni xotiraga yuborishdagi xato. `status` 0 bo'lsa, javob umuman kelmagan. */
export class UploadError extends Error {
  status: number;
  megabytes: number;
  constructor(status: number, size: number) {
    super(`upload ${status}`);
    this.status = status;
    this.megabytes = Math.ceil(size / 1048576);
  }
}

type Progress = (percent: number) => void;

// fetch yuklash foizini bermaydi, shuning uchun XMLHttpRequest.
function put(url: string, blob: Blob, onProgress?: Progress): Promise<void> {
  return new Promise((done, fail) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('content-type', blob.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.floor((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) done();
      else fail(new UploadError(request.status, blob.size));
    };
    request.onerror = () => fail(new UploadError(0, blob.size));
    request.send(blob);
  });
}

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

async function send(
  api: Api, path: string, blob: Blob, extra: Record<string, string> = {}, onProgress?: Progress,
): Promise<void> {
  const { key, url } = await api<{ key: string; url: string }>(`${path}/upload-url`, {
    method: 'POST',
    body: { contentType: blob.type, size: blob.size },
  });
  await put(viaSite(url), blob, onProgress);
  await api(path, { method: 'POST', body: { key, ...extra } });
}

export async function uploadPhoto(api: Api, listingId: string, file: File): Promise<void> {
  await send(api, `/listings/${listingId}/photos`, await shrink(file));
}

export async function uploadVideo(
  api: Api, listingId: string, file: File, room: string, onProgress: Progress,
): Promise<void> {
  // Ba'zi telefonlar tur bermaydi: nomidan aniqlanadi. Mazmunni server tekshiradi.
  const type = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime' : 'video/mp4');
  await send(api, `/listings/${listingId}/videos`, new Blob([file], { type }), { room }, onProgress);
}
