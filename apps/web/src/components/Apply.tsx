'use client';

// Ijarachi uy egasi tasdiqlagan savollarga javob beradi.
import { useEffect, useState, type FormEvent } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { ApiError, type Api } from '../lib/session';

type Data = { applied: string | null; questions: { id: string; text: string }[] };
type Props = { api: Api; t: (typeof texts)[Locale]; listingId: string };

export default function Apply({ api, t, listingId }: Props) {
  const [data, setData] = useState<Data | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const c = t.hire;

  useEffect(() => {
    void api<Data>(`/catalog/${listingId}/questions`).then(setData).catch(() => setError(t.failed));
  }, [api, listingId, t.failed]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/listings/${listingId}/applications`, {
        method: 'POST',
        body: { answers: data!.questions.map(({ id }) => ({ questionId: id, value: answers[id]?.trim() ?? '' })) },
      });
      setSent(true);
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 409 ? c.changed : t.sendFailed);
    }
    setBusy(false);
  }

  if (sent || data?.applied) return <p className="card" role="status">{c.sent}</p>;
  if (!data) return error ? <p className="card error" role="alert">{error}</p> : null;

  return (
    <form className="card" onSubmit={(event) => void submit(event)}>
      <strong>{c.apply}</strong>
      {data.questions.length > 0 && <p className="hint">{c.intro}</p>}
      {data.questions.map((question) => (
        <label key={question.id}>
          {question.text}
          <textarea rows={2} required maxLength={500} value={answers[question.id] ?? ''}
            onChange={(event) => setAnswers((all) => ({ ...all, [question.id]: event.target.value }))} />
        </label>
      ))}
      <p className="hint">{c.noSecrets}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? t.sending : c.applySend}</button>
    </form>
  );
}
