'use client';

// E'lon joylash: bitta ekran. Majburiy: joylashuv, narx, xona soni.
import { useRef, useState, type FormEvent } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { ApiError, type Api } from '../lib/session';
import { uploadPhoto, uploadVideo, UploadError } from '../lib/upload';
import MapPicker, { type Point } from './MapPicker';

const DISTRICTS = [
  'Bektemir', 'Chilonzor', 'Mirobod', "Mirzo Ulug'bek", 'Olmazor', 'Sergeli',
  'Shayxontohur', 'Uchtepa', 'Yakkasaroy', 'Yangihayot', 'Yashnobod', 'Yunusobod',
];
const MAX_PHOTOS = 30;
const MAX_VIDEOS = 10;
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
// Bazaga shu nomlar yoziladi; ekranda tanlangan tildagi nomi ko'rsatiladi (tartib bir xil).
const ROOMS = ['Mehmonxona', 'Yotoqxona', 'Oshxona', 'Hammom', 'Dahliz', 'Boshqa'];

type Props = { api: Api; t: (typeof texts)[Locale]; onDone: () => void; onCancel: () => void };

export default function NewListing({ api, t, onDone, onCancel }: Props) {
  const [rooms, setRooms] = useState(0);
  const [point, setPoint] = useState<Point | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [videos, setVideos] = useState<{ file: File; room: number }[]>([]);
  const [room, setRoom] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  // Xatodan keyin qayta yuborilganda ikkinchi e'lon yaratilmaydi va yuklangan rasm takrorlanmaydi.
  const created = useRef<string | null>(null);
  const uploaded = useRef(new Set<File>());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rooms) return setError(t.chooseRooms);
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const body = {
      city: text('city'),
      district: text('district'),
      mahalla: text('mahalla'),
      address: text('address'),
      price: Number(text('price').replace(/\s/g, '').replace(',', '.')),
      currency: text('currency'),
      rooms,
      minTerm: text('minTerm') ? Number(text('minTerm')) : null,
      cadastreNumber: text('cadastre') || null,
      amenities: text('amenities').split(',').map((item) => item.trim()).filter(Boolean),
      latitude: point?.latitude ?? null,
      longitude: point?.longitude ?? null,
    };

    setError('');
    setBusy(t.sending);
    try {
      if (created.current) {
        await api(`/listings/${created.current}`, { method: 'PATCH', body });
      } else {
        created.current = (await api<{ id: string }>('/listings', { method: 'POST', body })).id;
      }
      const waiting = photos.filter((file) => !uploaded.current.has(file));
      for (const [index, file] of waiting.entries()) {
        setBusy(`${t.uploading} ${index + 1}/${waiting.length}`);
        await uploadPhoto(api, created.current, file);
        uploaded.current.add(file);
      }
      const clips = videos.filter((video) => !uploaded.current.has(video.file));
      for (const [index, video] of clips.entries()) {
        const label = `${t.uploadingVideo} ${index + 1}/${clips.length}`;
        setBusy(label);
        await uploadVideo(api, created.current, video.file, ROOMS[video.room]!, (percent) =>
          setBusy(percent < 100 ? `${label} · ${percent}%` : t.checkingVideo));
        uploaded.current.add(video.file);
      }
      await api(`/listings/${created.current}/submit`, { method: 'POST' });
      onDone();
    } catch (failure) {
      const fields = failure instanceof ApiError ? failure.fields : [];
      const names = fields.map((field) => t.fields[field as keyof typeof t.fields] ?? field);
      // Video rad etilsa, server sababini aytadi (uzunlik, o'lcham).
      const reason = failure instanceof ApiError ? failure.reason : '';
      // Sababi noma'lum bo'lsa ham kod ko'rsatiladi: nima bo'lganini aniqlash uchun.
      let message = reason || t.sendFailed;
      if (failure instanceof ApiError && !reason) message += ` (HTTP ${failure.status})`;
      if (failure instanceof UploadError) {
        const cause = failure.status === 413 ? t.fileTooBig : failure.status ? `HTTP ${failure.status}` : t.connectionLost;
        message = `${t.uploadFailed} (${failure.megabytes} MB): ${cause}`;
      }
      setError(names.length ? `${t.checkFields} ${names.join(', ')}` : message);
      setBusy('');
    }
  }

  return (
    <main>
      <header>
        <h1>{t.newListing}</h1>
        <button type="button" className="plain" onClick={onCancel} disabled={!!busy}>{t.cancel}</button>
      </header>

      <form onSubmit={(event) => void submit(event)}>
        <label>{t.fields.city}<input name="city" defaultValue="Toshkent" required maxLength={100} /></label>
        <label>
          {t.fields.district}
          <input name="district" list="districts" required maxLength={100} autoComplete="off" />
        </label>
        <datalist id="districts">
          {DISTRICTS.map((district) => <option key={district} value={district} />)}
        </datalist>
        <label>{t.fields.mahalla}<input name="mahalla" required maxLength={100} /></label>
        <label>{t.fields.address}<input name="address" required maxLength={200} /></label>

        <button type="button" className="plain" onClick={() => setMapOpen(!mapOpen)} aria-expanded={mapOpen}>
          {point ? `✓ ${t.mapPicked}` : t.pickOnMap}
        </button>
        {mapOpen && (
          <>
            <MapPicker value={point} onPick={setPoint} />
            <p className="hint">{t.mapPrivacy}</p>
          </>
        )}

        <div className="row">
          <label className="grow">{t.fields.price}<input name="price" inputMode="decimal" required /></label>
          <label>
            {t.currency}
            <select name="currency"><option>UZS</option><option>USD</option></select>
          </label>
        </div>

        <fieldset>
          <legend>{t.fields.rooms}</legend>
          <div className="choices">
            {[1, 2, 3, 4, 5].map((count) => (
              <button type="button" key={count} aria-pressed={rooms === count}
                className={rooms === count ? '' : 'plain'} onClick={() => { setRooms(count); setError(''); }}>
                {count === 5 ? '5+' : count}
              </button>
            ))}
          </div>
        </fieldset>

        <label>
          {t.photos}
          <input type="file" accept="image/*" multiple
            onChange={(event) => setPhotos([...(event.target.files ?? [])].slice(0, MAX_PHOTOS))} />
        </label>
        <p className="hint">{photos.length ? `${photos.length} ${t.selected}` : t.photoPrivacy}</p>

        <fieldset>
          <legend>{t.videos}</legend>
          <p className="hint">{t.videoHint}</p>
          <div className="row">
            <label className="grow">
              {t.room}
              <select value={room} onChange={(event) => setRoom(Number(event.target.value))}>
                {t.roomNames.map((name, index) => <option key={name} value={index}>{name}</option>)}
              </select>
            </label>
            <label className="grow">
              {t.addVideo}
              <input type="file" accept="video/mp4,video/quicktime" disabled={!!busy || videos.length >= MAX_VIDEOS}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.size > MAX_VIDEO_BYTES) return setError(t.videoTooBig);
                  setError('');
                  setVideos((list) => [...list, { file, room }]);
                }} />
            </label>
          </div>
          {videos.length > 0 && (
            <ul>
              {videos.map((video, index) => (
                <li className="card row" key={index}>
                  <span>{t.roomNames[video.room]} · {Math.ceil(video.file.size / 1048576)} MB</span>
                  <button type="button" className="plain" disabled={!!busy || uploaded.current.has(video.file)}
                    onClick={() => setVideos((list) => list.filter((item) => item !== video))}>
                    {t.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <details>
          <summary>{t.more}</summary>
          <label>{t.fields.minTerm}<input name="minTerm" type="number" min={1} max={120} inputMode="numeric" /></label>
          <label>{t.fields.amenities}<input name="amenities" /></label>
          <label>{t.fields.cadastreNumber}<input name="cadastre" maxLength={50} /></label>
          <p className="hint">{t.cadastreHint}</p>
        </details>

        {error && <p className="card error" role="alert">{error}</p>}
        <button type="submit" disabled={!!busy}>{busy || t.send}</button>
      </form>
    </main>
  );
}
