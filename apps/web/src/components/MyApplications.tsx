'use client';

// Ijarachining arizalari: tasdiqlanganida uy egasining raqami ko'rinadi.
import { useEffect, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import type { Api } from '../lib/session';
import Documents from './Documents';

type Mine = {
  id: string;
  status: string;
  district: string;
  mahalla: string;
  price: string;
  currency: string;
  owner: { name: string; phone: string | null } | null;
};

export default function MyApplications({ api, t }: { api: Api; t: (typeof texts)[Locale] }) {
  const [list, setList] = useState<Mine[]>([]);
  const c = t.hire;

  useEffect(() => {
    // Yuklanmasa, bo'lim ko'rinmaydi: asosiy sahifa ishlayveradi.
    void api<Mine[]>('/applications/mine').then(setList).catch(() => undefined);
  }, [api]);

  if (!list.length) return null;
  return (
    <>
      <h2>{c.mine}</h2>
      <ul>
        {list.map((item) => (
          <li className="card" key={item.id}>
            <div className="row">
              <strong>{Number(item.price).toLocaleString('ru-RU')} {item.currency}</strong>
              <span className="hint">{c.status[item.status as keyof typeof c.status] ?? item.status}</span>
            </div>
            <p>{item.district}, {item.mahalla}</p>
            {item.owner?.phone && (
              <p>{item.owner.name}: <a href={`tel:${item.owner.phone}`}>{item.owner.phone}</a></p>
            )}
            {['approved', 'verified'].includes(item.status) && <p className="error">{t.noMoneyYet}</p>}
            {item.status === 'approved' && <Documents api={api} t={t} applicationId={item.id} />}
          </li>
        ))}
      </ul>
    </>
  );
}
