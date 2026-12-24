// S3 turidagi fayl xotirasi. Bo'limlar yopiq: faylga faqat qisqa muddatli havola orqali kiriladi.
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Env } from '../env.js';

export const BUCKETS = ['media', 'tours', 'documents'] as const;
export type Bucket = (typeof BUCKETS)[number];

// Hujjat havolasi eng qisqa (TZ: "havola qisqa muddat ishlaydi").
const DOWNLOAD_SECONDS: Record<Bucket, number> = { media: 3600, tours: 3600, documents: 120 };
const UPLOAD_SECONDS = 600;

export class Storage {
  private readonly client: S3Client;

  constructor(env: Env) {
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
      forcePathStyle: true,
      // Aks holda havolaga bo'sh tananing nazorat yig'indisi qo'shilib, yuklash rad etiladi.
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  }

  /** Kalitni server yaratadi: foydalanuvchi fayl nomi yoki yo'l tanlay olmaydi. */
  newKey(): string {
    return randomUUID();
  }

  /** Havola faqat aytilgan tur va hajmdagi faylni qabul qiladi. */
  uploadUrl(bucket: Bucket, key: string, contentType: string, size: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: size }),
      { expiresIn: UPLOAD_SECONDS, signableHeaders: new Set(['content-type', 'content-length']) },
    );
  }

  downloadUrl(bucket: Bucket, key: string): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: bucket, Key: key }), {
      expiresIn: DOWNLOAD_SECONDS[bucket],
    });
  }

  async delete(bucket: Bucket, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  /** Obyekt yo'q bo'lsa `null`. */
  async get(bucket: Bucket, key: string): Promise<Uint8Array | null> {
    try {
      const { Body } = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return Body ? await Body.transformToByteArray() : null;
    } catch (error) {
      if ((error as Error).name === 'NoSuchKey') return null;
      throw error;
    }
  }

  async put(bucket: Bucket, key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
  }

  /** Katta obyektni xotiraga olmasdan faylga yozadi. Obyekt yo'q bo'lsa `false`. */
  async download(bucket: Bucket, key: string, path: string): Promise<boolean> {
    try {
      const { Body } = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!Body) return false;
      await pipeline(Body as Readable, createWriteStream(path));
      return true;
    } catch (error) {
      if ((error as Error).name === 'NoSuchKey') return false;
      throw error;
    }
  }

  async putFile(bucket: Bucket, key: string, path: string, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({
      Bucket: bucket, Key: key, Body: createReadStream(path), ContentLength: (await stat(path)).size,
      ContentType: contentType,
    }));
  }

  async createBuckets(): Promise<void> {
    for (const bucket of BUCKETS) {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: bucket }));
      } catch (error) {
        const name = (error as Error).name;
        if (name !== 'BucketAlreadyOwnedByYou' && name !== 'BucketAlreadyExists') throw error;
      }
    }
  }

  close(): void {
    this.client.destroy();
  }
}
