'use client';

// Gapirib berish: mikrofondan yozadi, serverga yuboradi va matnini qaytaradi.
import { useEffect, useRef, useState } from 'react';
import type { texts, Locale } from '../lib/i18n';
import { authorization } from '../lib/session';

const LIMIT_MS = 2 * 60 * 1000;

type Props = {
  t: (typeof texts)[Locale];
  path: string;
  disabled: boolean;
  onText: (text: string) => void;
  onError: (message: string) => void;
};

export default function VoiceButton({ t, path, disabled, onText, onError }: Props) {
  const [state, setState] = useState<'idle' | 'recording' | 'sending'>('idle');
  const recorder = useRef<MediaRecorder | null>(null);
  const c = t.hire;

  // Sahifadan chiqilsa, mikrofon o'chadi va yozuv yuborilmaydi.
  useEffect(() => () => {
    const active = recorder.current;
    if (!active) return;
    active.onstop = null;
    active.stream.getTracks().forEach((track) => track.stop());
  }, []);

  async function start() {
    onError('');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onError(c.noMic);
    }
    const next = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const timer = setTimeout(() => next.state === 'recording' && next.stop(), LIMIT_MS);
    next.ondataavailable = (event) => chunks.push(event.data);
    next.onstop = () => {
      clearTimeout(timer);
      stream.getTracks().forEach((track) => track.stop());
      recorder.current = null;
      void send(new Blob(chunks, { type: next.mimeType }));
    };
    next.start();
    recorder.current = next;
    setState('recording');
  }

  async function send(audio: Blob) {
    setState('sending');
    try {
      const response = await fetch(`/api${path}`, {
        method: 'POST',
        headers: { authorization: authorization(), 'content-type': audio.type.split(';')[0] || 'audio/webm' },
        body: audio,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      onText(((await response.json()) as { text: string }).text);
    } catch (failure) {
      onError(`${t.uploadFailed}: ${(failure as Error).message}`);
    }
    setState('idle');
  }

  return (
    <>
      <button type="button" disabled={state === 'sending' || (disabled && state === 'idle')}
        onClick={() => (state === 'recording' ? recorder.current?.stop() : void start())}>
        {state === 'recording' ? c.stop : state === 'sending' ? c.transcribing : c.speak}
      </button>
      <p className="hint" role="status">{state === 'recording' ? c.listening : c.voiceHint}</p>
    </>
  );
}
