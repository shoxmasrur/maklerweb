'use client';

// Ijarachi: qidiruv va e'lon sahifasi. Aniq manzil bu yerda yo'q (server bermaydi).
import { useEffect, useState } from 'react';
import Apply from './Apply';
import type { texts, Locale } from '../lib/i18n';
import { REGIONS } from '../lib/regions';
import { ApiError, type Api } from '../lib/session';
import { viaSite } from '../lib/upload';

type Summary = {
  id: string;
  city: string;
  district: string;
  mahalla: string;
  price: string;
  currency: string;
  rooms: number;
  minTerm: number | null;
  amenities: string[];
  ownershipVerified: boolean;
  own: boolean;
};
type Card = Summary & { photo: string | null; videos: number };
type Details = Summary & { photos: { id: string; url: string }[]; videos: { id: string; room: string; url: string }[] };

type Props = { api: Api; t: (typeof texts)[Locale]; onBack: () => void };

const price = (item: Summary) => `${Number(item.price).toLocaleString('ru-RU')} ${item.currency}`;

export default function Catalog({ api, t, onBack }: Props) {
  const [filter, setFilter] = useState({ city: '', district: '', rooms: '', maxPrice: '', currency: 'UZS' });
  const [cards, setCards] = useState<Card[] | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [reason, setReason] = useState('');
  const [reported, setReported] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Narx yozilayotganda har harfga so'rov ketmaydi; eski javob yangisining ustiga yozilmaydi.
    let stale = false;
    const timer = setTimeout(() => {
      const query = new URLSearchParams();
      if (filter.city) query.set('city', filter.city);
      if (filter.district) query.set('district', filter.district);
      if (filter.rooms) query.set('rooms', filter.rooms);
      const maxPrice = filter.maxPrice.replace(/\D/g, '');
      if (Number(maxPrice)) {
        query.set('maxPrice', maxPrice);
        query.set('currency', filter.currency);
      }
      api<Card[]>(`/catalog?${query}`)
        .then((found) => {
          if (stale) return;
          setCards(found);
          setError('');
        })
        .catch(() => !stale && setError(t.failed));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [api, filter, t.failed]);

  async function open(id: string) {
    setReason('');
    setReported(false);
    setError('');
    try {
      setDetails(await api<Details>(`/catalog/${id}`));
      window.scrollTo(0, 0);
    } catch {
      setError(t.failed);
    }
  }

  async function report() {
    setError('');
    try {
      await api(`/listings/${details!.id}/complaints`, { method: 'POST', body: { reason: reason.trim() } });
      setReported(true);
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 404 ? t.gone : t.sendFailed);
    }
  }

  if (details) {
    return (
      <main>
        <header>
          <h1>{price(details)}</h1>
          <button type="button" className="plain" onClick={() => setDetails(null)}>{t.back}</button>
        </header>
        <div className="card stack">
          <strong>{details.city}, {details.district}, {details.mahalla}</strong>
          <p>{details.rooms} {t.rooms}{details.minTerm && ` · ${t.fields.minTerm}: ${details.minTerm}`}</p>
          {details.amenities.length > 0 && <p>{details.amenities.join(', ')}</p>}
          <p className="hint">{t.ownership}: {details.ownershipVerified ? t.confirmed : t.notConfirmed}</p>
          <p className="hint">{t.addressHidden}</p>
        </div>
        <p className="card error">{t.noMoneyYet}</p>

        {details.photos.length > 0 && (
          <div className="strip">
            {details.photos.map((photo, index) => (
              <img key={photo.id} src={viaSite(photo.url)} alt={`${t.photos} ${index + 1}`} />
            ))}
          </div>
        )}
        {details.videos.map((video) => (
          <figure key={video.id}>
            {video.room && <figcaption className="hint">{video.room}</figcaption>}
            <video src={viaSite(video.url)} controls playsInline preload="metadata" />
          </figure>
        ))}

        {!details.own && <Apply key={details.id} api={api} t={t} listingId={details.id} />}

        {!details.own && (
          <details>
            <summary>{t.report}</summary>
            {reported ? (
              <p className="card" role="status">{t.reportSent}</p>
            ) : (
              <div className="stack">
                <label>
                  {t.reportReason}
                  <input value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} />
                </label>
                <button type="button" className="plain" disabled={!reason.trim()} onClick={() => void report()}>
                  {t.reportSend}
                </button>
              </div>
            )}
          </details>
        )}
        {error && <p className="card error" role="alert">{error}</p>}
      </main>
    );
  }

  const set = (patch: Partial<typeof filter>) => setFilter((current) => ({ ...current, ...patch }));

  return (
    <main>
      <header>
        <h1>{t.search}</h1>
        <button type="button" className="plain" onClick={onBack}>{t.back}</button>
      </header>

      <label>
        {t.fields.city}
        <select value={filter.city} onChange={(event) => set({ city: event.target.value, district: '' })}>
          <option value="">{t.any}</option>
          {Object.keys(REGIONS).map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>
        {t.fields.district}
        <select value={filter.district} disabled={!filter.city} onChange={(event) => set({ district: event.target.value })}>
          <option value="">{t.any}</option>
          {(REGIONS[filter.city] ?? []).map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <div className="row">
        <label className="grow">
          {t.fields.rooms}
          <select value={filter.rooms} onChange={(event) => set({ rooms: event.target.value })}>
            <option value="">{t.any}</option>
            {[1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count === 5 ? '5+' : count}</option>)}
          </select>
        </label>
        <label className="grow">
          {t.maxPrice}
          <input value={filter.maxPrice} inputMode="numeric" onChange={(event) => set({ maxPrice: event.target.value })} />
        </label>
        <label>
          {t.currency}
          <select value={filter.currency} onChange={(event) => set({ currency: event.target.value })}>
            <option>UZS</option>
            <option>USD</option>
          </select>
        </label>
      </div>

      {error && <p className="card error" role="alert">{error}</p>}
      {!cards && !error && <p className="hint" role="status">{t.loading}</p>}
      {cards?.length === 0 && <p className="card hint">{t.nothingFound}</p>}
      <ul>
        {cards?.map((card) => (
          <li key={card.id}>
            <button type="button" className="card item" onClick={() => void open(card.id)}>
              {card.photo && <img className="cover" src={viaSite(card.photo)} alt="" />}
              <span className="row">
                <strong>{price(card)}</strong>
                {card.own && <span className="hint">{t.yours}</span>}
              </span>
              <span className="line">{card.district}, {card.mahalla} · {card.rooms} {t.rooms}</span>
              {card.videos > 0 && <span className="line hint">{t.videoTitle}: {card.videos}</span>}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
