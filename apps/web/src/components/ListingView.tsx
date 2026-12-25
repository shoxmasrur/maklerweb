'use client';

// Uy egasi o'z e'lonini to'liq ko'radi: holat, ma'lumot, rasm, video va 3D holati.
import { useEffect, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import type { Api, ListingDetails } from '../lib/session';
import { viaSite } from '../lib/upload';
import Candidates from './Candidates';
import NewListing from './NewListing';
import Rental from './Rental';

type Props = { api: Api; t: (typeof texts)[Locale]; id: string; onBack: () => void };

export default function ListingView({ api, t, id, onBack }: Props) {
  const [listing, setListing] = useState<ListingDetails | null>(null);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (editing) return;
    setListing(null);
    void api<ListingDetails>(`/listings/${id}`).then(setListing).catch(() => setFailed(true));
  }, [api, id, editing]);

  if (editing && listing) {
    const close = () => setEditing(false);
    return <NewListing api={api} t={t} listing={listing} onDone={close} onCancel={close} />;
  }

  const rows: [string, string][] = listing ? [
    [t.fields.price, `${Number(listing.price).toLocaleString('ru-RU')} ${listing.currency}`],
    [t.fields.rooms, String(listing.rooms)],
    [t.fields.city, listing.city],
    [t.fields.district, listing.district],
    [t.fields.mahalla, listing.mahalla],
    [t.fields.address, listing.address],
    [t.fields.minTerm, listing.minTerm ? String(listing.minTerm) : '—'],
    [t.fields.amenities, listing.amenities.join(', ') || '—'],
    [t.fields.cadastreNumber, listing.cadastreNumber ?? '—'],
    [t.ownership, listing.ownershipVerified ? t.confirmed : t.notConfirmed],
  ] : [];

  return (
    <main>
      <header>
        <h1>{t.listing}</h1>
        <button type="button" className="plain" onClick={onBack}>{t.back}</button>
      </header>
      {failed && <p className="card error" role="alert">{t.failed}</p>}
      {!listing && !failed && <p className="hint" role="status">{t.loading}</p>}
      {listing && (
        <>
          <div className="card stack">
            <strong>{t.status[listing.status]}</strong>
            <p className="hint">{t.statusHint[listing.status]}</p>
            {listing.status === 'rejected' && listing.rejectReason && (
              <p className="error">{t.rejected}: {listing.rejectReason}</p>
            )}
          </div>
          {listing.status !== 'closed' && (
            <button type="button" onClick={() => setEditing(true)}>{t.edit}</button>
          )}

          <dl className="card">
            {rows.map(([name, value]) => (
              <div key={name}><dt className="hint">{name}</dt><dd>{value}</dd></div>
            ))}
          </dl>
          {listing.latitude !== null && (
            <a href={`https://www.openstreetmap.org/?mlat=${listing.latitude}&mlon=${listing.longitude}#map=17/${listing.latitude}/${listing.longitude}`}
              target="_blank" rel="noreferrer">{t.showOnMap}</a>
          )}

          {listing.status !== 'closed' && (
            <Candidates api={api} t={t} listingId={listing.id} price={listing.price}
              onClosed={() => setListing({ ...listing, status: 'closed' })} />
          )}

          {listing.status === 'closed' && <Rental api={api} t={t} listing={listing} />}

          <h2>{t.photos} · {listing.photos.length}</h2>
          {listing.photos.length > 0 && (
            <div className="strip">
              {listing.photos.map((photo, index) => (
                <img key={photo.id} src={viaSite(photo.url)} alt={`${t.photos} ${index + 1}`} />
              ))}
            </div>
          )}

          <h2>{t.videoTitle} · {listing.videos.length}</h2>
          {listing.videos.map((video) => (
            <figure key={video.id}>
              {video.room && <figcaption className="hint">{video.room}</figcaption>}
              <video src={viaSite(video.url)} controls playsInline preload="metadata" />
            </figure>
          ))}

          <h2>{t.tour}</h2>
          <p className="card hint">{t.tourPending}</p>
        </>
      )}
    </main>
  );
}
