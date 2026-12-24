// Bot orqali xabar. Yuborilmasa ham asosiy amal bekor bo'lmaydi: holat ilovada ko'rinadi.
export class Notifier {
  constructor(private readonly token: string) {}

  async send(telegramId: bigint, text: string): Promise<void> {
    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: telegramId.toString(), text }),
        signal: AbortSignal.timeout(10_000),
      });
      // Matn va token jurnalga yozilmaydi: matnda telefon bo'lishi mumkin.
      if (!response.ok) console.error('Telegram: HTTP', response.status);
    } catch (error) {
      console.error('Telegram:', (error as Error).name);
    }
  }
}
