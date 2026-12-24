# 3D sinovi: 2 ta kvartira

Maqsad: butun kvartira bo'ylab yurish mumkinligini bepul kreditlar bilan dastlabki tekshirish.
Bu TZ mezoni (10 tadan 7 ta) o'rniga o'tmaydi: natija yaxshi bo'lsa, to'liq sinov qilinadi.

Ro'yxatdan o'tganda 10 bepul kredit beriladi, har skan 1 kredit. Ikki kvartirada xonalar
(oshxona va hammom bilan) jami 10 tadan oshmasin. 10 ta bo'lsa, qayta olishga zaxira qolmaydi.

## Video olish (butun kvartira, bitta video)

Qaror (2026-12-24): uy egasi bitta video yuklaydi. Quyidagi bandlardagi "xona" o'rniga butun kvartira tushuniladi:
kirish eshigidan boshlab hamma xonaga kirib, boshlagan joyga qaytiladi. Bunday videodan 3D sifati hali sinalmagan.

- Egasining roziligini oling.
- Uy raqami, oila rasmlari, hujjatlar va odamlar kadrga tushmasin.
- Chiroqlarni yoqing, video davomida yorug'lik va eshiklarni o'zgartirmang.
- 1920×1080, ko'pi bilan 3 daqiqa. Zoom ishlatmang.
- Sekin yuring, devor bo'ylab aylaning, kamerani xona ichiga qarating.
- Ikki balandlikda aylaning: ko'krak va bel darajasida.
- Oxirida boshlagan joyingizga qayting.
- Oyna, ko'zgu va oq devor xato berishi mumkin: ularni alohida qayd qiling.

## Yuborish

1. https://www.kiriengine.app/api orqali developer akkaunt oching va API kalit oling.
2. `tools/kiri-sinov/.env.example` ni `.env` qilib nusxalang va kalitni yozing. Kalitni chatga yubormang.
3. Videolarni `tools/kiri-sinov/videolar/` ga qo'ying.
4. Shu papkada:

```bash
node scan.ts videolar/zal.mp4 k1 zal                            # faqat tekshiradi
node --env-file=.env scan.ts videolar/zal.mp4 k1 zal --yubor    # 1 kredit yechiladi
```

Natija `natijalar/` ga zip bo'lib tushadi.

## Hisobot

| Kvartira | Xona | Chiqdimi | Erkin yurish | Xatolar (oyna, devor) | Daqiqa |
|---|---|---|---|---|---|
| | | | | | |
