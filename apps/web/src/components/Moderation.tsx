'use client';

// Moderator: navbatdagi e'lonlar, egalik hujjati va shikoyatlar (FR-12).
import { useCallback, useEffect, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { ApiError, type Api } from '../lib/session';

type QueueItem = {
  id: string;
  version: string;
  city: string;
  district: string;
  mahalla: string;
  address: string;
  price: string;
  currency: string;
  rooms: number;
  latitude: number | null;
  longitude: number | null;
  cadastreNumber: string | null;
  ownershipVerifiedAt: string | null;
  owner: { name: string; phone: string | null };
  photos: string[];
  videos: { room: string; url: string }[];
  ownershipDocuments: { id: string; status: string }[];
};
type Complaint = { id: string; reason: string; listing: { address: string; status: string } };

type Props = { api: Api; t: (typeof texts)[Locale]; onBack: () => void };

const LOCAL_STORAGE = process.env.NEXT_PUBLIC_S3_ORIGIN ?? '';
const viaSite = (url: string) => (LOCAL_STORAGE ? url.replace(LOCAL_STORAGE, '/s3') : url);

export default function Moderation({ api, t, onBack }: Props) {
  const [data, setData] = useState<{ queue: QueueItem[]; complaints: Complaint[] } | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const m = t.review;

  const load = useCallback(async () => {
    try {
      const [queue, complaints] = await Promise.all([
        api<QueueItem[]>('/moderation/listings'),
        api<Complaint[]>('/moderation/complaints'),
      ]);
      setData({ queue, complaints });
    } catch {
      setError(t.failed);
    }
  }, [api, t.failed]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(path: string, body: unknown) {
    setBusy(true);
    setError('');
    try {
      await api(path, { method: 'POST', body });
    } catch (failure) {
      // 409: e'lon o'zgargan yoki allaqachon hal qilingan; yangi ro'yxat olinadi.
      setError(failure instanceof ApiError && failure.status === 409 ? m.changed : t.sendFailed);
    }
    await load();
    setBusy(false);
  }

  async function open(documentId: string) {
    setError('');
    try {
      const { url } = await api<{ url: string }>(`/moderation/ownership/${documentId}/open`, { method: 'POST' });
      // Havola qisqa muddatli. Alohida oyna o'rniga havola: Telegram ichida oyna ochilmasligi mumkin.
      setLinks((all) => ({ ...all, [documentId]: viaSite(url) }));
      await load();
    } catch {
      setError(t.sendFailed);
    }
  }

  return (
    <main>
      <header>
        <h1>{m.title}</h1>
        <button type="button" className="plain" onClick={onBack}>{m.back}</button>
      </header>
      {error && <p className="card error" role="alert">{error}</p>}
      {!data && !error && <p className="hint" role="status">{t.loading}</p>}

      {data && (
        <>
          <h2>{m.queue} · {data.queue.length}</h2>
          {data.queue.length === 0 && <p className="card hint">{m.empty}</p>}
          {data.queue.map((item) => (
            <article className="card stack" key={item.id}>
              <strong>{Number(item.price).toLocaleString('ru-RU')} {item.currency} · {item.rooms} {t.rooms}</strong>
              <p>{item.city}, {item.district}, {item.mahalla}, {item.address}</p>
              <p className="hint">{m.owner}: {item.owner.name}{item.owner.phone && `, ${item.owner.phone}`}</p>
              {item.latitude !== null && (
                <a href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=17/${item.latitude}/${item.longitude}`}
                  target="_blank" rel="noreferrer">{m.map}</a>
              )}
              {item.photos.length > 0 && (
                <div className="strip">
                  {item.photos.map((url, index) => (
                    <img key={url} src={viaSite(url)} alt={`${t.photos} ${index + 1}`} />
                  ))}
                </div>
              )}
              {item.videos.map((video) => (
                <figure key={video.url}>
                  <figcaption className="hint">{video.room}</figcaption>
                  <video src={viaSite(video.url)} controls playsInline preload="metadata" />
                </figure>
              ))}

              <p>
                {t.fields.cadastreNumber}: {item.cadastreNumber ?? '—'}
                {item.ownershipVerifiedAt && ` · ✓ ${m.verified}`}
              </p>
              {item.ownershipDocuments.filter((document) => document.status !== 'deleted').map((document, index) => (
                links[document.id] ? (
                  <a key={document.id} href={links[document.id]} target="_blank" rel="noreferrer">{m.view} {index + 1}</a>
                ) : (
                  <button type="button" className="plain" key={document.id} onClick={() => void open(document.id)}>
                    {m.openDocument} {index + 1}
                  </button>
                )
              ))}
              {item.cadastreNumber && item.ownershipDocuments.some((document) => document.status === 'seen') && (
                <button type="button" className="plain" disabled={busy}
                  onClick={() => void act(`/moderation/listings/${item.id}/ownership`,
                    { version: item.version, verified: !item.ownershipVerifiedAt })}>
                  {item.ownershipVerifiedAt ? m.revoke : m.verify}
                </button>
              )}

              <button type="button" disabled={busy}
                onClick={() => void act(`/moderation/listings/${item.id}/approve`, { version: item.version })}>
                {m.approve}
              </button>
              <label>
                {m.reason}
                <input value={reasons[item.id] ?? ''} maxLength={500}
                  onChange={(event) => setReasons((all) => ({ ...all, [item.id]: event.target.value }))} />
              </label>
              <button type="button" className="plain" disabled={busy || (reasons[item.id]?.trim().length ?? 0) < 3}
                onClick={() => void act(`/moderation/listings/${item.id}/reject`,
                  { version: item.version, reason: reasons[item.id]!.trim() })}>
                {m.reject}
              </button>
            </article>
          ))}

          <h2>{m.complaints} · {data.complaints.length}</h2>
          {data.complaints.map((complaint) => (
            <article className="card stack" key={complaint.id}>
              <p>{complaint.reason}</p>
              <p className="hint">{complaint.listing.address}</p>
              <button type="button" disabled={busy}
                onClick={() => void act(`/moderation/complaints/${complaint.id}`, { status: 'resolved', closeListing: true })}>
                {m.closeListing}
              </button>
              <button type="button" className="plain" disabled={busy}
                onClick={() => void act(`/moderation/complaints/${complaint.id}`, { status: 'dismissed' })}>
                {m.dismiss}
              </button>
            </article>
          ))}
        </>
      )}
    </main>
  );
}
