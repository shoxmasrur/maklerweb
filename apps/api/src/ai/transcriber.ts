// Uy egasining ovozini matnga aylantiradi (nai.uz). Hujjat: https://docs.neuronai.uz/api/speech-to-text
// Ovoz saqlanmaydi.
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { Language } from './interviewer.js';

const ENDPOINT = 'https://my.neuronai.uz/api/v1/stt/transcribe';

// Brauzer yozadigan formatlar: Android webm/ogg, iOS mp4.
const EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export class Transcriber {
  constructor(private readonly apiKey: string | undefined) {}

  async text(audio: Buffer, contentType: string, language: Language): Promise<string> {
    const type = contentType.split(';')[0]!.trim().toLowerCase();
    const extension = EXTENSIONS[type];
    if (!extension || !audio.length) throw new BadRequestException("Ovoz formati qo'llab-quvvatlanmaydi");
    if (!this.apiKey) throw new ServiceUnavailableException('Ovoz xizmati ulanmagan');

    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(audio)], { type }), `ovoz.${extension}`);
    form.set('language', language);
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}` },
        body: form,
        signal: AbortSignal.timeout(120_000),
      });
      const body = (await response.json()) as { data?: { text?: string }; error?: { code?: string } };
      if (!response.ok || typeof body.data?.text !== 'string') {
        throw new Error(`HTTP ${response.status} ${body.error?.code ?? ''}`);
      }
      return body.data.text.trim();
    } catch (error) {
      console.error('STT:', (error as Error).message);
      throw new ServiceUnavailableException("Ovoz matnga aylanmadi, qayta urinib ko'ring yoki yozing");
    }
  }
}
