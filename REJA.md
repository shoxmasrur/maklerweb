# Ish rejasi: Maklersiz ijara ilovasi

Manba: `Maklersiz ijara ilovasi texnik vazifa.pdf`. Ziddiyat bo'lsa, TZ ustun.

**TZ'dan farq:** mobil ilova (React Native) o'rniga **Telegram Mini App** (Next.js). Uy egasi, ijarachi va moderator Telegram ichidan foydalanadi. Kirish Telegram orqali, SMS kod o'rniga (FR-01 dan farq).

**Mahsulot qoidasi:** uy egasidan ortiqcha narsa so'ralmaydi. Majburiy maydonlar: joylashuv (shahar, tuman, mahalla, manzil), narx, xona soni. Qolgani ixtiyoriy yoki avtomatik to'ldiriladi.

**Ishlash tartibi**
- Ishlar yuqoridan pastga bajariladi. Bosqich mezoni bajarilmaguncha keyingisi boshlanmaydi.
- Ish tekshirilgandan keyingina `[x]` qo'yiladi.
- **(siz)** belgisi: foydalanuvchi bajaradi yoki hal qiladi.

## 0-bosqich. Tayyorgarlik

- [x] 0.1 3D sinovi: 2 ta kvartira to'liq, bepul kreditlar bilan
- [x] 0.2 Uchala rol uchun bitta Telegram Mini App
- [x] 0.3 Git ochish, `.gitignore` (`.env`, videolar)
- [x] 0.4 Monorepo tuzilishi: `apps/api`, `apps/web`, `packages/shared`

## 1-bosqich. 3D sinovi

> Qaror: KIRI'da sinov sayt tayyor bo'lganda o'tkaziladi, ungacha API kalit ishlatilmaydi.
> 1-bosqich mezoni 2-bosqichni to'xtatib turmaydi.

- [ ] 1.1 (siz) KIRI Engine akkaunti va API kalit
- [x] 1.2 KIRI API hujjatini o'qish: narx, limitlar, natija formati
- [x] 1.3 Video olish yo'riqnomasi: [docs/3d-sinov.md](docs/3d-sinov.md)
- [ ] 1.4 (siz) 2 ta kvartira videosi, jami 10 xonagacha (3 daqiqagacha, 1920×1080; egasining roziligi bilan)
- [ ] 1.5 Skript: videoni yuborish, holatni kutish, natijani yuklab olish (`tools/kiri-sinov`, yozilgan; haqiqiy API bilan sinalmagan)
- [ ] 1.6 Gaussian splatting natijasini brauzerda va telefonda ochib ko'rish
- [ ] 1.7 Hisobot: sifat, oyna va oq devor xatolari, vaqt, narx

**TZ mezoni:** 10 tadan kamida 7 tasida xonalar bo'ylab erkin yurish mumkin.
2 kvartira dastlabki sinov, xolos: 2-bosqichga o'tishdan oldin natijani ko'rib qaror qilamiz.

## 2-bosqich. Asos (FR-01, FR-02, FR-12)

- [x] 2.1 NestJS skeleti, PostgreSQL, Redis (lokal), `.env` tekshiruvi
- [x] 2.2 Prisma sxemasi. TZ'ga qo'shimcha: `User.role` (moderator), kadastr raqami, egalik hujjati
- [ ] 2.3 (siz) @BotFather'da bot ochish; Mini App uchun HTTPS manzil
- [x] 2.4 Telegram `initData` ni serverda tekshirib kirish, telefonni kontakt ulashish orqali olish, sessiya, limitlar (haqiqiy bot bilan 2.3 dan keyin sinaladi: imzo va webhook'ni ro'yxatdan o'tkazish)
- [x] 2.5 Ruxsatlar (egalik va rol), AuditLog (2.7 va 2.8 endpoint'larida ulanadi)
- [x] 2.6 S3 xotira: video, 3D va hujjatlar alohida
- [x] 2.7 E'lon yaratish va tahrirlash API, rasm yuklash (metama'lumot o'chiriladi)
- [x] 2.8 Saytda moderator bo'limi: e'lon, egalik va shikoyatlar (API tayyor; sahifalar 2.9 dan keyin)
- [x] 2.9 Next.js Mini App skeleti, Telegram mavzusi, o'zbek va rus tili, kirish (haqiqiy Telegram ichida sinalmagan: HTTPS kerak)
- [x] 2.10 E'lon yaratish sahifasi. «Kartadan belgilash» (OpenStreetMap + Leaflet); aniq nuqta uchrashuvgacha boshqalarga ko'rsatilmaydi. Tahrirlash sahifasi hali yo'q
- [ ] 2.11 Testlar: kirish, ruxsatlar, e'lon

**Mezon:** uy egasi telefondan e'lon joylay oladi.

## 3-bosqich. Uyni ko'rish (FR-03, FR-05, FR-06)

- [ ] 3.1 (yuklash va ko'rsatma tayyor; Telegram ichida kamera bilan olish telefonda sinalmagan) Tayyor videoni yuklash va olish bo'yicha ko'rsatma (Telegram ichida kamera bilan olishni alohida sinash) (uy raqami va oila rasmlari haqida eslatma)
- [ ] 3.2 BullMQ 3D navbati, qayta urinish
- [ ] 3.3 3D holati, uy egasining tasdiqlashi yoki qayta olishi
- [ ] 3.4 E'lon sahifasi: "Haqiqiy video" tayyor; "3D ichida yurish" 3D ulangach
- [ ] 3.5 Qidiruv (shahar, tuman, narx, xona) tayyor, faqat mahallagacha ko'rinadi; xaritada ko'rsatish qolgan
- [ ] 3.6 Testlar, 3D ishlamaydigan holat ham

**Mezon:** 3D ishlamay qolsa ham video ochiladi.

## Mahsulot oqimi (2026-12-24 da aniqlashtirilgan, TZ'dan farqli joylari bor)

1. Uy egasi butun kvartira bo'ylab **bitta video** yuklaydi (olish ko'rsatmasi ilovada).
2. Qanday ijarachi xohlashini **yozadi yoki ovoz bilan aytadi** (STT: nai.uz).
3. AI shundan savollar tuzadi, uy egasi tasdiqlaydi.
4. AI uyni olmoqchi bo'lgan har bir odam bilan **alohida** suhbat qiladi. Ma'lumotlar aralashmaydi.
5. Uy egasiga: talablarga necha foiz mos va nimalar to'g'ri kelmaydi. Qarorni uy egasi qabul qiladi.
6. Uy egasi tasdiqlasa, ijarachiga xabar va **uy egasining telefon raqami** boradi (TZ'da: uchrashuv kelishilgandan keyin edi).
7. Ular telefonda kelishadi. Keyin bot uy egasidan so'raydi: kelishdingizmi, uyga odam qo'yildimi.

> **Holat (2026-12-24):** 7 bandli oqimning birinchi varianti tayyor: AI savol tuzadi, uy egasi tasdiqlaydi, ijarachi bir shaklda javob beradi, AI foiz va izoh chiqaradi, tasdiqdan keyin raqam yuboriladi, bir kundan keyin natija so'raladi. Ovozli kiritish va ijarachi bilan erkin suhbat ham tayyor. Hujjatlar tayyor (2026-12-25): uy egasi hujjatning o'zini ko'radi (qaror qilingan). Savollar uy egasining tilida tuziladi, boshqa tildagi ijarachiga tarjima qilinmaydi.

## 4-bosqich. AI suhbat (FR-04, FR-07)

- [x] 4.1 (siz) AI model provayderi: Anthropic (ovoz: nai.uz). Oylik byudjet chegarasi belgilanmagan
- [x] 4.2 Talabdan savol tuzish (yozma va ovoz), qat'iy JSON tekshiruvi
- [x] 4.3 Uy egasi savollarni tahrirlab tasdiqlaydi
- [x] 4.4 Taqiqlangan mavzular filtri (millat, din, sog'liq, siyosat)
- [x] 4.5 Telefon va hujjat raqamini AI'ga yuborishdan oldin yashirish
- [x] 4.6 Chat: AI o'zini tanishtiradi, noma'lum savolni uy egasiga yuboradi
- [x] 4.7 Kartochka: mos / mos emas / noaniq, manba, to'liq suhbat. Mos kelmaganlar ham ko'rinadi
- [x] 4.8 Holat o'zgarganda bot orqali xabar
- [x] 4.9 20 ta sinov suhbati (o'zbek va rus): `pnpm eval:ai` (haqiqiy AI, pullik). 2026-12-25: to'qima javob, rad etish va taqiqlangan savol yo'q

**Mezon:** 20 ta suhbatda AI javob to'qimaydi va hech kimni rad etmaydi.

## 5-bosqich. Tanlash (FR-08, FR-09, FR-10)

- [x] 5.1 Ariza holatlari bitta joyda (state machine): `apps/api/src/applications/status.ts`
- [x] 5.2 Kartochkalarni solishtirish, maqullash, rad etish
- [x] 5.3 Rozilik ekrani va hujjat yuklash (Telegram ichida telefonda sinalmagan)
- [x] 5.4 Hujjatga qisqa muddatli havola, har ochilish AuditLog'ga
- [x] 5.5 30 kundan keyin avtomatik o'chirish (`cancelled` ham kirsin)
- ~~5.6 Uchrashuv vaqtini kelishish (FR-10)~~ bekor qilindi (2026-12-25, qaror): raqam tasdiqdan keyin ochiladi, ular telefonda kelishadi
- [x] 5.7 Testlar: ruxsatlar va holat o'tishlari

**Mezon:** maqullanmagan nomzoddan hujjat so'ralmaydi.

## 6-bosqich. Yakun (FR-11)

- [x] 6.1 "Uyni ko'rmaguncha pul bermang" ogohlantirishi: e'lon sahifasi, "Mening arizalarim" va tasdiq xabari (o'zbek, rus)
- [x] 6.2 "Pulni oldim": summa, sana, davr (oldindan to'ldirilgan). "Ha, odam qo'yildi" tugmasi o'rnini bosadi
- [x] 6.3 E'lonni yopish, qolgan nomzodlarga xabar
- [x] 6.4 ijara.soliq.uz'ga yo'naltirish, "Keyinroq" bosilganda jarima eslatmasi (jarima miqdori TZ'dan olingan, yurist tekshiruvi 7.1 da)
- [x] 6.5 To'liq jarayon testi (API orqali): `apps/api/test/e2e.test.ts`. Ekranlar brauzer va Telegramda sinalmagan (7.4)

**Mezon:** e'lon yopiladi, boshqa nomzodlarga xabar boradi.

## 7-bosqich. Haqiqiy sinov

- [ ] 7.1 (siz) Yurist xulosasi (shaxsiy ma'lumotlar)
- [ ] 7.2 Xavfsizlik tekshiruvi. Kod ko'rildi (2026-12-25): kirish limiti foydalanuvchiga bog'landi, zaif paket versiyalari yangilandi, ikki xavfsizlik header'i qo'shildi. Ochiq qolganlar:
  - server qo'yilgach qayta tekshirish (HTTPS, S3, loglar)
  - tasdiqlanmay qolgan `uploads/` fayllari o'chmaydi (S3 lifecycle, 7.3)
  - uy egasi javob bermasa, ijarachi hujjati o'chmaydi (**(siz)**: muddat, taklif 60 kun)
  - kadastr hujjatlarining saqlash muddati yo'q (**(siz)**)
- [ ] 7.3 Server, zaxira nusxa, monitoring
- [ ] 7.4 Telegram'ning Android, iPhone va kompyuter versiyalarida sinov
- [ ] 7.5 (siz) Bitta shaharda 10 ta uy egasi

**Mezon:** kamida 3 ta uy maklersiz ijaraga beriladi.

## Ochiq savollar (siz)

| Savol | Qachongacha kerak |
|---|---|
| Ijarachi ham "Pul berdim" deb belgilaydimi? | 6-bosqich |
| Daromad modeli va 3D xarajatini kim to'laydi? | 7-bosqich |
| Birinchi shahar | 7-bosqich |
