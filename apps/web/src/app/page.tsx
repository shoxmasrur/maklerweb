'use client';

import { useCallback, useEffect, useState } from 'react';
import Catalog from '../components/Catalog';
import ListingView from '../components/ListingView';
import Moderation from '../components/Moderation';
import MyApplications from '../components/MyApplications';
import NewListing from '../components/NewListing';
import { texts, type Locale } from '../lib/i18n';
import { deviceLocale, signIn, type Api, type Listing, type User } from '../lib/session';

type State =
  | { step: 'loading' }
  | { step: 'outside' }
  | { step: 'error' }
  | { step: 'ready'; user: User; api: Api; listings: Listing[] };

export default function Home() {
  const [state, setState] = useState<State>({ step: 'loading' });
  const [locale, setLocale] = useState<Locale>('uz');
  const [creating, setCreating] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    setState({ step: 'loading' });
    setLocale(deviceLocale());
    try {
      const session = await signIn();
      if (!session) return setState({ step: 'outside' });
      setLocale(session.user.locale);
      const listings = await session.api<Listing[]>('/listings/mine');
      setState({ step: 'ready', ...session, listings });
    } catch {
      setState({ step: 'error' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = texts[locale];

  if (state.step === 'loading') return <main><p className="hint" role="status">{t.loading}</p></main>;
  if (state.step === 'outside') return <main><p className="card">{t.openInTelegram}</p></main>;
  if (state.step === 'error') {
    return (
      <main>
        <p className="card" role="alert">{t.failed}</p>
        <button onClick={() => void load()}>{t.retry}</button>
      </main>
    );
  }

  const { user, api, listings } = state;
  const other: Locale = locale === 'uz' ? 'ru' : 'uz';

  if (creating) {
    const done = () => {
      setCreating(false);
      void api<Listing[]>('/listings/mine')
        .then((fresh) => setState({ step: 'ready', user, api, listings: fresh }))
        .catch(() => setState({ step: 'error' }));
    };
    // Bekor qilinganda ham ro'yxat yangilanadi: qoralama yaratilgan bo'lishi mumkin.
    return <NewListing api={api} t={t} onDone={done} onCancel={done} />;
  }

  if (searching) return <Catalog api={api} t={t} onBack={() => setSearching(false)} />;

  if (opened) return <ListingView api={api} t={t} id={opened} onBack={() => { setOpened(null); void load(); }} />;

  if (reviewing) return <Moderation api={api} t={t} onBack={() => { setReviewing(false); void load(); }} />;

  async function switchLocale() {
    setLocale(other);
    // Saqlanmasa ham joriy oynada til o'zgaradi.
    await api('/me', { method: 'PATCH', body: { locale: other } }).catch(() => undefined);
  }

  return (
    <main>
      <header>
        <h1>{t.hello}, {user.name}</h1>
        <button className="plain" onClick={() => void switchLocale()} lang={other}>
          {other === 'ru' ? 'Русский' : "O'zbekcha"}
        </button>
      </header>
      <button onClick={() => setSearching(true)}>{t.search}</button>
      <button className="plain" onClick={() => setCreating(true)}>{t.addListing}</button>
      {/* Tugma faqat ko'rsatish uchun: ruxsatni server har so'rovda tekshiradi. */}
      {user.role === 'moderator' && (
        <button className="plain" onClick={() => setReviewing(true)}>{t.review.title}</button>
      )}
      <MyApplications api={api} t={t} />
      <h2>{t.myListings}</h2>
      {listings.length === 0 ? (
        <p className="card hint">{t.empty}</p>
      ) : (
        <ul>
          {listings.map((listing) => (
            <li key={listing.id}>
              <button type="button" className="card item" onClick={() => setOpened(listing.id)}>
              <div className="row">
                <strong>{Number(listing.price).toLocaleString('ru-RU')} {listing.currency}</strong>
                <span className="hint">{t.status[listing.status]}</span>
              </div>
              <p>{listing.district}, {listing.mahalla} · {listing.rooms} {t.rooms}</p>
              {listing.status === 'rejected' && listing.rejectReason && (
                <p className="hint">{t.rejected}: {listing.rejectReason}</p>
              )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
