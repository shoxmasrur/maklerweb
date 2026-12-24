---
name: maxfiylik
description: Hujjat yuklash, shaxsiy ma'lumot, telefon, manzil, uy egaligi, log yoki o'chirish bilan bog'liq kodni yozganda va xavfsizlik tekshiruvida ishlatiladi.
---

# Maxfiylik va xavfsizlik

Eng katta xavf: begona uyni e'lon qiladigan firibgar va hujjatlar tarqalishi.

Tekshiruv ro'yxati:
- Kadastr tekshirilmaguncha e'londa "tasdiqlanmagan" belgisi.
- Hujjatni faqat shu e'lon egasi ko'radi; havola qisqa muddatli; har ochilish AuditLog'da.
- Yuklashdan oldin rozilik: kim ko'radi, qachon o'chadi.
- Rad etilgan yoki yakunlangan ariza hujjatlari 30 kundan keyin o'chadi.
- Uchrashuvgacha telefon yo'q, manzil faqat mahalla (API javobi va xaritada ham).
- AI xizmatiga telefon va hujjat raqami yuborilmaydi.
- Loglarda telefon, SMS kod, hujjat havolasi yo'q.
- SMS kod, chat va arizaga limit.
- Testlarda haqiqiy hujjat ishlatilmaydi.
- Yuz orqali tekshiruv birinchi versiyada yo'q. Ishga tushirishdan oldin yurist xulosasi kerak.

Yordamchi: ecc:security-review
