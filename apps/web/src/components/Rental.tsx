'use client';

// Yopilgan e'lon: kimga berilgani va ijara.soliq.uz shartnomasi (FR-11, REJA 6.4). Shartnoma ixtiyoriy.
import { useEffect, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import type { Api, ListingDetails } from '../lib/session';

const SOLIQ_URL = 'https://ijara.soliq.uz';

type Deal = { tenant: string; amount: string; currency: string; paidAt: string; periodStart: string; periodEnd: string };
type Props = { api: Api; t: (typeof texts)[Locale]; listing: ListingDetails };

export default function Rental({ api, t, listing }: Props) {
  const [deal, setDeal] = useState<Deal | null>(null);
  const [later, setLater] = useState(false);
  const [failed, setFailed] = useState(false);
  const c = t.hire;

  useEffect(() => {
    void api<{ rental: Deal | null }>(`/listings/${listing.id}/rental`)
      .then(({ rental }) => setDeal(rental))
      .catch(() => setFailed(true));
  }, [api, listing.id]);

  if (failed) return <p className="card error" role="alert">{t.failed}</p>;
  if (!deal) return null;

  const money = (amount: string, currency: string) => `${Number(amount).toLocaleString('ru-RU')} ${currency}`;
  // Saytga qo'lda kiritiladi (ochiq API yo'q), shuning uchun hammasi bir joyda.
  const rows: [string, string][] = [
    [c.sender.tenant, deal.tenant],
    [t.fields.address, `${listing.city}, ${listing.district}, ${listing.mahalla}, ${listing.address}`],
    [t.fields.cadastreNumber, listing.cadastreNumber ?? '—'],
    [t.fields.price, money(listing.price, listing.currency)],
    [c.amount, money(deal.amount, deal.currency)],
    [c.paidAt, deal.paidAt],
    [c.period, `${deal.periodStart} – ${deal.periodEnd}`],
  ];

  return (
    <div className="card stack">
      <strong>{c.rented}</strong>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}><dt className="hint">{name}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <p className="hint">{c.contractHint}</p>
      <a href={SOLIQ_URL} target="_blank" rel="noreferrer">{c.contract}</a>
      {later ? (
        <p className="error" role="status">{c.fine}</p>
      ) : (
        <button type="button" className="plain" onClick={() => setLater(true)}>{c.later}</button>
      )}
    </div>
  );
}
