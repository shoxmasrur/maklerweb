/** Turi mijoz aytganidan emas, faylning birinchi baytlaridan aniqlanadi. */
export function detect(file: Uint8Array): { type: string; extension: string } | null {
  const head = Buffer.from(file.subarray(0, 12)).toString('latin1');
  if (head.startsWith('%PDF-')) return { type: 'application/pdf', extension: 'pdf' };
  if (head.startsWith('\xff\xd8\xff')) return { type: 'image/jpeg', extension: 'jpg' };
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return { type: 'image/png', extension: 'png' };
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return { type: 'image/webp', extension: 'webp' };
  return null;
}
