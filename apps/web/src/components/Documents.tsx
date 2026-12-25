'use client';

// Maqullangan ijarachi: avval kim ko'rishi va qachon o'chishini o'qib rozi bo'ladi, keyin yuklaydi.
import { useCallback, useEffect, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { authorization, type Api } from '../lib/session';

const MAX_BYTES = 10 * 1024 * 1024;

type Required = { requirementId: string; label: string; uploaded: boolean };
type Props = { api: Api; t: (typeof texts)[Locale]; applicationId: string };

export default function Documents({ api, t, applicationId }: Props) {
  const [list, setList] = useState<Required[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const c = t.hire;
  const path = `/applications/${applicationId}/documents`;

  const load = useCallback(() => api<Required[]>(path).then(setList), [api, path]);

  useEffect(() => {
    void load().catch(() => setError(t.failed));
  }, [load, t.failed]);

  async function upload(requirementId: string, file: File) {
    setError('');
    if (file.size > MAX_BYTES) return setError(c.documentTooBig);
    setBusy(true);
    try {
      const response = await fetch(`/api${path}/${requirementId}?consent=true`, {
        method: 'POST',
        headers: { authorization: authorization(), 'content-type': file.type || 'application/octet-stream' },
        body: file,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await load();
    } catch (failure) {
      setError(`${t.uploadFailed}: ${(failure as Error).message}`);
    }
    setBusy(false);
  }

  if (!list.length) return error ? <p className="error" role="alert">{error}</p> : null;
  return (
    <div className="stack">
      <strong>{c.documents}</strong>
      <p className="hint">{c.consentText}</p>
      <label className="row">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span className="grow">{c.consent}</span>
      </label>
      {list.map((item) => (
        <label key={item.requirementId}>
          {item.uploaded ? '✓ ' : ''}{item.label}
          <input type="file" accept="image/*,application/pdf" disabled={!consent || busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void upload(item.requirementId, file);
            }} />
        </label>
      ))}
      {busy && <p className="hint" role="status">{t.sending}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
