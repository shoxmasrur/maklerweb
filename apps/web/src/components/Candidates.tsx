'use client';

// Uy egasi: ijarachiga savollar va nomzodlar. AI faqat solishtiradi, qaror uy egasiniki.
import { useCallback, useEffect, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { ApiError, type Api, type User } from '../lib/session';
import { viaSite } from '../lib/upload';
import { Messages, type Message } from './Apply';
import PaymentForm from './PaymentForm';
import VoiceButton from './VoiceButton';

type Question = {
  id: string; text: string; approved: boolean; rule: string; proofType: string | null; proof: boolean;
};
type Draft = { ownerText: string; questions: Question[]; skipped?: string[] };
type Candidate = {
  id: string;
  name: string;
  status: string;
  summary: string | null;
  movedIn: boolean | null;
  percent: number | null;
  messages: Message[];
  asked: { id: string; text: string; answer: string | null }[];
  answers: { question: string; value: string; match: 'yes' | 'no' | 'unclear'; note: string }[];
  documents: { id: string | null; label: string; seen: boolean }[];
};

const MARK = { yes: '✓', no: '✗', unclear: '?' } as const;

type Props = { api: Api; t: (typeof texts)[Locale]; listingId: string; price: string; onClosed: () => void };

export default function Candidates({ api, t, listingId, price, onClosed }: Props) {
  const [ownerText, setOwnerText] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [phone, setPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [links, setLinks] = useState<Record<string, string>>({});
  const c = t.hire;
  const base = `/listings/${listingId}`;

  const show = (draft: Draft) => {
    setOwnerText(draft.ownerText);
    setQuestions(draft.questions);
    setSkipped(draft.skipped ?? []);
  };
  const loadCandidates = useCallback(async () => {
    setCandidates(await api<Candidate[]>(`${base}/applications`));
  }, [api, base]);

  useEffect(() => {
    void Promise.all([
      api<Draft>(`${base}/questions`).then(show),
      loadCandidates(),
      api<User>('/me').then((me) => setPhone(me.phone)),
    ]).catch(() => setError(t.failed));
  }, [api, base, loadCandidates, t.failed]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError('');
    try {
      await action();
    } catch (failure) {
      const reason = failure instanceof ApiError ? failure.reason : '';
      setError(reason || t.sendFailed);
    }
    setBusy('');
  }

  const generate = (text = ownerText) => run(c.generating, async () => {
    show(await api<Draft>(`${base}/questions/generate`, { method: 'POST', body: { text: text.trim() } }));
  });

  /** Aytilgan gap matnga qo'shiladi va savollar darrov tuziladi; uy egasi keyin tahrirlay oladi. */
  function heard(spoken: string) {
    const text = [ownerText.trim(), spoken].filter(Boolean).join(' ').slice(0, 2000);
    setOwnerText(text);
    if (text.length >= 10) void generate(text);
  }

  const approve = () => run(t.sending, async () => {
    const body = {
      questions: questions.filter((q) => q.text.trim()).map(({ id, text, proof }) => ({ id, text: text.trim(), proof })),
    };
    show(await api<Draft>(`${base}/questions`, { method: 'PUT', body }));
  });

  const decide = (id: string, path: string, body?: unknown) => run(t.sending, async () => {
    await api(`/applications/${id}/${path}`, { method: 'POST', body });
    await loadCandidates();
    // To'lov belgilansa, e'lon yopiladi.
    if (path === 'payment') onClosed();
  });

  /** Havola qisqa muddatli. Alohida oyna o'rniga havola: Telegram ichida oyna ochilmasligi mumkin. */
  const open = (documentId: string) => run(t.sending, async () => {
    const { url } = await api<{ url: string }>(`/documents/${documentId}/open`, { method: 'POST' });
    setLinks((all) => ({ ...all, [documentId]: viaSite(url) }));
    await loadCandidates();
  });

  /** Telegram raqamni botga yuboradi; webhook uni bir necha soniyada yozadi. */
  function sharePhone() {
    window.Telegram?.WebApp?.requestContact?.((shared) => {
      if (!shared) return;
      void run(t.sending, async () => {
        for (let attempt = 0; attempt < 10; attempt++) {
          const me = await api<User>('/me');
          if (me.phone) return setPhone(me.phone);
          await new Promise((done) => setTimeout(done, 1000));
        }
        throw new Error('phone');
      });
    });
  }

  const unsaved = questions.length > 0 && questions.some((q) => !q.approved);

  return (
    <>
      <h2>{c.title}</h2>
      <div className="card stack">
        <label>
          {c.wanted}
          <textarea value={ownerText} maxLength={2000} rows={4} onChange={(event) => setOwnerText(event.target.value)} />
        </label>
        <p className="hint">{c.wantedHint}</p>
        <VoiceButton t={t} path={`${base}/questions/voice`} disabled={!!busy} onText={heard} onError={setError} />
        <button type="button" className="plain" disabled={!!busy || ownerText.trim().length < 10} onClick={() => void generate()}>
          {busy === c.generating ? c.generating : c.generate}
        </button>

        {skipped.length > 0 && <p className="hint">{c.skipped} {skipped.join('; ')}</p>}
        {questions.map((question, index) => (
          <div key={question.id}>
            <div className="row">
              <textarea className="grow" rows={2} value={question.text} maxLength={300} aria-label={`${c.question} ${index + 1}`}
                onChange={(event) => setQuestions((list) => list.map((q) => (
                  q.id === question.id ? { ...q, text: event.target.value, approved: false } : q)))} />
              <button type="button" className="plain" disabled={!!busy} aria-label={t.remove}
                onClick={() => setQuestions((list) => list.filter((q) => q.id !== question.id)
                  .map((q) => ({ ...q, approved: false })))}>✕</button>
            </div>
            {question.proofType && (
              <label className="row">
                <input type="checkbox" checked={question.proof}
                  onChange={(event) => setQuestions((list) => list.map((q) => (
                    q.id === question.id ? { ...q, proof: event.target.checked, approved: false } : q)))} />
                <span className="grow hint">{c.askProof} {question.proofType}</span>
              </label>
            )}
          </div>
        ))}
        {unsaved && (
          <button type="button" disabled={!!busy} onClick={() => void approve()}>{c.approveQuestions}</button>
        )}
        {questions.length > 0 && !unsaved && <p className="hint">✓ {c.approved}</p>}
      </div>

      {error && <p className="card error" role="alert">{error}</p>}

      <h2>{c.candidates} · {candidates.length}</h2>
      {phone === null && candidates.length > 0 && (
        <div className="card stack">
          <p className="hint">{c.phoneNeeded}</p>
          <button type="button" disabled={!!busy} onClick={sharePhone}>{c.sharePhone}</button>
        </div>
      )}
      {candidates.length === 0 && <p className="card hint">{c.none}</p>}
      {candidates.map((candidate) => (
        <article className="card stack" key={candidate.id}>
          <div className="row">
            <strong>{candidate.name}</strong>
            <strong>{c.match}: {candidate.percent === null ? '—' : `${candidate.percent}%`}</strong>
          </div>
          <p className="hint">{c.status[candidate.status as keyof typeof c.status] ?? candidate.status}</p>
          {candidate.summary && <p>{candidate.summary}</p>}
          <details>
            <summary>{c.answers}</summary>
            {candidate.answers.map((answer) => (
              <p key={answer.question}>
                <span className={answer.match === 'no' ? 'error' : ''}>{MARK[answer.match]}</span> {answer.question}<br />
                <strong>{answer.value}</strong>
                {answer.note && <span className="hint"><br />{answer.note}</span>}
              </p>
            ))}
          </details>

          {candidate.messages.length > 0 && (
            <details>
              <summary>{c.chat}</summary>
              <Messages list={candidate.messages} t={t} mine="owner" />
            </details>
          )}
          {candidate.asked.filter((question) => question.answer === null).map((question) => (
            <div className="stack" key={question.id}>
              <p>{c.asked}: <strong>{question.text}</strong></p>
              <textarea rows={2} maxLength={500} value={replies[question.id] ?? ''} aria-label={c.replyHint}
                placeholder={c.replyHint}
                onChange={(event) => setReplies((all) => ({ ...all, [question.id]: event.target.value }))} />
              <button type="button" disabled={!!busy || !replies[question.id]?.trim()}
                onClick={() => void decide(candidate.id, `questions/${question.id}`, { text: replies[question.id]!.trim() })}>
                {c.reply}
              </button>
            </div>
          ))}

          {candidate.documents.map((document, index) => (
            <div className="row" key={`${document.label}-${index}`}>
              <span className="grow">{document.seen ? '✓ ' : ''}{document.label}</span>
              {document.id === null ? (
                <span className="hint">{c.notUploaded}</span>
              ) : links[document.id] ? (
                <a href={links[document.id]} target="_blank" rel="noreferrer">{c.viewDocument}</a>
              ) : (
                <button type="button" className="plain" disabled={!!busy} onClick={() => void open(document.id!)}>
                  {c.openDocument}
                </button>
              )}
            </div>
          ))}

          {candidate.status === 'ready' && (
            <button type="button" disabled={!!busy || !phone} onClick={() => void decide(candidate.id, 'approve')}>
              {c.approve}
            </button>
          )}
          {['new', 'ready', 'approved', 'verified'].includes(candidate.status) && candidate.movedIn === null && (
            <button type="button" className="plain" disabled={!!busy} onClick={() => void decide(candidate.id, 'reject')}>
              {c.reject}
            </button>
          )}
          {['approved', 'verified'].includes(candidate.status) && candidate.movedIn === null && (
            <>
              <p>{c.outcome}</p>
              <PaymentForm t={t} price={price} disabled={!!busy}
                onPay={(payment) => void decide(candidate.id, 'payment', payment)} />
              <button type="button" className="plain" disabled={!!busy}
                onClick={() => void decide(candidate.id, 'outcome', { movedIn: false })}>
                {c.notMovedIn}
              </button>
            </>
          )}
        </article>
      ))}
    </>
  );
}
