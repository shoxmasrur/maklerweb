'use client';

// Ijarachining AI yordamchi bilan suhbati: savollarga javob beradi va uy haqida so'raydi.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { ApiError, type Api } from '../lib/session';

export type Message = { sender: 'ai' | 'tenant' | 'owner'; text: string };
type Chat = { status: string | null; messages: Message[] };
type Props = { api: Api; t: (typeof texts)[Locale]; listingId: string };

export function Messages({ list, t, mine }: { list: Message[]; t: Props['t']; mine: Message['sender'] }) {
  return (
    <div className="stack" aria-live="polite">
      {list.map((message, index) => (
        <p className={message.sender === mine ? 'bubble mine' : 'bubble'} key={index}>
          <span className="hint">{t.hire.sender[message.sender]}</span>
          <br />
          {message.text}
        </p>
      ))}
    </div>
  );
}

export default function Apply({ api, t, listingId }: Props) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const c = t.hire;
  const path = `/catalog/${listingId}/chat`;

  const load = useCallback(() => api<Chat>(path).then(setChat), [api, path]);

  useEffect(() => {
    void load().catch(() => setError(t.failed));
    // Uy egasining javobi suhbat ochiq turganda ham ko'rinsin.
    const timer = setInterval(() => void load().catch(() => undefined), 20_000);
    return () => clearInterval(timer);
  }, [load, t.failed]);

  async function post(body: { text?: string }) {
    setBusy(true);
    setError('');
    try {
      setChat(await api<Chat>(path, { method: 'POST', body }));
      setText('');
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 409 ? c.chatClosed : t.sendFailed);
    }
    setBusy(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim()) void post({ text: text.trim() });
  }

  if (!chat) return error ? <p className="card error" role="alert">{error}</p> : null;
  const open = chat.status !== 'rejected' && chat.status !== 'cancelled';

  return (
    <div className="card stack">
      <strong>{c.apply}</strong>
      {chat.status === null ? (
        <>
          <p className="hint">{c.intro}</p>
          <button type="button" disabled={busy} onClick={() => void post({})}>{busy ? t.sending : c.chatStart}</button>
        </>
      ) : (
        <>
          <Messages list={chat.messages} t={t} mine="tenant" />
          {busy && <p className="hint" role="status">{c.thinking}</p>}
          {open && (
            <form className="stack" onSubmit={submit}>
              <textarea rows={2} maxLength={500} value={text} aria-label={c.chatPlaceholder}
                placeholder={c.chatPlaceholder} onChange={(event) => setText(event.target.value)} />
              <button type="submit" disabled={busy || !text.trim()}>{c.chatSend}</button>
            </form>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
