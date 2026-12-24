// Bot orqali xabar. Yuborilmasa ham asosiy amal bekor bo'lmaydi: holat ilovada ko'rinadi.
export class Notifier {
  /** webAppUrl berilsa, har xabar tagida ilovani ochadigan tugma turadi. */
  constructor(
    private readonly token: string,
    private readonly webAppUrl?: string,
  ) {}

  async send(telegramId: bigint, text: string): Promise<void> {
    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: telegramId.toString(),
          text: text.slice(0, 4096),
          ...(this.webAppUrl && {
            reply_markup: { inline_keyboard: [[{ text: 'Ilovani ochish', web_app: { url: this.webAppUrl } }]] },
          }),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      // Matn va token jurnalga yozilmaydi: matnda telefon bo'lishi mumkin.
      if (!response.ok) {
        const { description } = (await response.json().catch(() => ({}))) as { description?: string };
        console.error('Telegram: HTTP', response.status, description ?? '');
      }
    } catch (error) {
      console.error('Telegram:', (error as Error).name);
    }
  }
}
