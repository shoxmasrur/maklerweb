'use client';

// "Pulni oldim" (REJA 6.2): hammasi oldindan to'ldirilgan, uy egasi faqat tekshirib tasdiqlaydi.
import type { FormEvent } from 'react';
import type { texts, Locale } from '../lib/i18n';

export type Payment = { amount: number; paidAt: string; periodStart: string; periodEnd: string };
type Props = { t: (typeof texts)[Locale]; price: string; disabled: boolean; onPay: (payment: Payment) => void };

/** Qurilma mintaqasidagi sana, YYYY-MM-DD. */
function day(monthsAhead = 0): string {
  const date = new Date();
  date.setMonth(date.getMonth() + monthsAhead);
  return date.toLocaleDateString('en-CA');
}

export default function PaymentForm({ t, price, disabled, onPay }: Props) {
  const c = t.hire;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onPay({
      amount: Number(values.get('amount')),
      paidAt: String(values.get('paidAt')),
      periodStart: String(values.get('periodStart')),
      periodEnd: String(values.get('periodEnd')),
    });
  }

  return (
    <details>
      <summary>{c.gotMoney}</summary>
      <form onSubmit={submit}>
        <label>{c.amount}<input name="amount" type="number" min="1" step="any" required defaultValue={Number(price)} /></label>
        <label>{c.paidAt}<input name="paidAt" type="date" required max={day()} defaultValue={day()} /></label>
        <label>{c.periodStart}<input name="periodStart" type="date" required defaultValue={day()} /></label>
        <label>{c.periodEnd}<input name="periodEnd" type="date" required defaultValue={day(1)} /></label>
        <p className="hint">{c.closesListing}</p>
        <button type="submit" disabled={disabled}>{c.confirmPaid}</button>
      </form>
    </details>
  );
}
