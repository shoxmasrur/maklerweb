// E'lon so'rovlari. Majburiy: joylashuv, narx, xona soni. Qolgani ixtiyoriy.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);

const fields = {
  city: text(100),
  district: text(100),
  mahalla: text(100),
  address: text(200),
  price: z.number().positive().max(999_999_999_999),
  rooms: z.int().min(1).max(20),
  currency: z.enum(['UZS', 'USD']),
  minTerm: z.int().min(1).max(120).nullable(),
  amenities: z.array(text(50)).max(30),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  cadastreNumber: text(50).nullable(),
};

/** Xarita nuqtasi ikkala koordinata bilan birga o'zgaradi. */
const point = (value: { latitude?: number | null; longitude?: number | null }) =>
  (value.latitude === undefined) === (value.longitude === undefined) &&
  (value.latitude === null) === (value.longitude === null);

// strictObject: `status`, `ownerId` kabi maydonlarni mijoz o'zgartira olmaydi.
export const createListing = z
  .strictObject({
    ...fields,
    currency: fields.currency.optional(),
    minTerm: fields.minTerm.optional(),
    amenities: fields.amenities.optional(),
    latitude: fields.latitude.optional(),
    longitude: fields.longitude.optional(),
    cadastreNumber: fields.cadastreNumber.optional(),
  })
  .refine(point, { path: ['latitude'] });

export const updateListing = z.strictObject(fields).partial().refine(point, { path: ['latitude'] });

// Qidiruv: URL parametrlari matn bo'lib keladi.
export const catalogQuery = z.strictObject({
  city: text(100).optional(),
  district: text(100).optional(),
  rooms: z.coerce.number().int().min(1).max(20).optional(),
  maxPrice: z.coerce.number().positive().max(999_999_999_999).optional(),
  currency: z.enum(['UZS', 'USD']).optional(),
});

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export const uploadRequest = z.strictObject({
  contentType: z.enum(PHOTO_TYPES),
  size: z.int().positive().max(MAX_PHOTO_BYTES),
});

export const confirmRequest = z.strictObject({ key: z.string().max(200) });

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

export const videoUploadRequest = z.strictObject({
  contentType: z.enum(['video/mp4', 'video/quicktime']),
  size: z.int().positive().max(MAX_VIDEO_BYTES),
});

// Xona nomi 3D skan va ko'rsatish uchun kerak.
export const videoConfirmRequest = z.strictObject({ key: z.string().max(200), room: text(50) });

export const documentUploadRequest = z.strictObject({
  contentType: z.enum([...PHOTO_TYPES, 'application/pdf']),
  size: z.int().positive().max(MAX_PHOTO_BYTES),
});

export const complaintRequest = z.strictObject({ reason: text(1000) });

export function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.') || 'body'))];
    throw new BadRequestException({ message: "Noto'g'ri ma'lumot", fields });
  }
  return result.data;
}
