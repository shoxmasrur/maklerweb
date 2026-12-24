// Ishlatish: node --env-file=.env scan.ts <video.mp4> <kvartira> <xona> [--yubor]
// --yubor bo'lmasa faqat video tekshiriladi, hech narsa yuborilmaydi.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { STATUS, checkVideo, getModelUrl, getStatus, submit, type State } from './kiri.ts';

const OUT = fileURLToPath(new URL('./natijalar/', import.meta.url));
const STATE_FILE = `${OUT}holat.json`;

async function probe(path: string) {
  const { stdout } = await promisify(execFile)('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height:format=duration', '-of', 'json', path,
  ]);
  const json = JSON.parse(stdout);
  return {
    width: Number(json.streams[0]?.width),
    height: Number(json.streams[0]?.height),
    seconds: Number(json.format.duration),
  };
}

async function loadState(): Promise<State> {
  try {
    return JSON.parse(await readFile(STATE_FILE, 'utf8')) as State;
  } catch (error) {
    // Buzilgan faylni bo'sh deb olsak, pullik video qayta yuborilib ketadi.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

async function saveState(state: State) {
  await writeFile(`${STATE_FILE}.tmp`, JSON.stringify(state, null, 2));
  await rename(`${STATE_FILE}.tmp`, STATE_FILE);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { yubor: { type: 'boolean', default: false } },
});
const [videoPath, apartment, room] = positionals;
if (!videoPath || !apartment || !room) {
  console.error('Ishlatish: node --env-file=.env scan.ts <video.mp4> <kvartira> <xona> [--yubor]');
  process.exit(1);
}

const errors = checkVideo(await probe(videoPath));
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
if (!values.yubor) {
  console.log("Video yaroqli. Yuborish uchun --yubor qo'shing (1 kredit yechiladi).");
  process.exit(0);
}

const apiKey = process.env.KIRI_API_KEY;
if (!apiKey) {
  console.error("KIRI_API_KEY yo'q (.env faylini tekshiring)");
  process.exit(1);
}
const client = { apiKey, fetch };

await mkdir(OUT, { recursive: true });
const state = await loadState();
const video = await openAsBlob(videoPath, { type: 'video/mp4' });
const key = createHash('sha256').update(await readFile(videoPath)).digest('hex');

const started = Date.now();
const serialize = await submit(client, state, key, { apartment, room }, video, saveState);
console.log(`Vazifa: ${serialize}`);

let status = await getStatus(client, serialize);
while (status === STATUS.uploading || status === STATUS.queued || status === STATUS.processing) {
  console.log(`Holat ${status}, kutilmoqda...`);
  await sleep(30_000);
  status = await getStatus(client, serialize);
}

if (status !== STATUS.done) {
  state[key] = { ...state[key]!, state: 'failed' };
  await saveState(state);
  console.error(status === STATUS.expired ? 'Natija muddati tugagan' : `3D chiqmadi (holat ${status})`);
  process.exit(1);
}

const res = await fetch(await getModelUrl(client, serialize));
if (!res.ok) throw new Error(`Yuklab olishda HTTP ${res.status}`);
const zip = `${OUT}${serialize}.zip`;
await writeFile(zip, Buffer.from(await res.arrayBuffer()));
state[key] = { ...state[key]!, state: 'downloaded' };
await saveState(state);
console.log(`Tayyor: ${zip} (${Math.round((Date.now() - started) / 60_000)} daqiqa)`);
