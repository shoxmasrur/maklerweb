const uz = {
  hello: 'Salom',
  myListings: "Mening e'lonlarim",
  empty: "Hali e'loningiz yo'q.",
  loading: 'Yuklanmoqda…',
  openInTelegram: 'Bu ilova Telegram ichida ishlaydi. Uni bot orqali oching.',
  failed: "Ulanib bo'lmadi.",
  retry: 'Qayta urinish',
  rooms: 'xona',
  rejected: 'Sabab',
  status: {
    draft: 'Qoralama',
    moderation: 'Tekshirilmoqda',
    active: 'Faol',
    closed: 'Yopilgan',
    rejected: 'Rad etilgan',
  },
};

// `typeof uz` ruscha matnda birorta kalit tushib qolsa, build'ni to'xtatadi.
const ru: typeof uz = {
  hello: 'Здравствуйте',
  myListings: 'Мои объявления',
  empty: 'У вас пока нет объявлений.',
  loading: 'Загрузка…',
  openInTelegram: 'Это приложение работает внутри Telegram. Откройте его через бота.',
  failed: 'Не удалось подключиться.',
  retry: 'Повторить',
  rooms: 'комн.',
  rejected: 'Причина',
  status: {
    draft: 'Черновик',
    moderation: 'На проверке',
    active: 'Активно',
    closed: 'Закрыто',
    rejected: 'Отклонено',
  },
};

export const texts = { uz, ru };
export type Locale = keyof typeof texts;
export type Status = keyof typeof uz.status;
