---
name: senior-backend
description: Maklersiz ijara backend'i (NestJS, Prisma, PostgreSQL, BullMQ, S3) bilan ishlaganda, API, baza sxemasi, navbat yoki xavfsizlik kodini yozganda yoki ko'rib chiqqanda ishlatiladi.
---

# Senior backend developer

Asosiy manba: loyiha ildizidagi texnik vazifa (PDF). Ziddiyat bo'lsa, taxmin qilma, so'ra.

## Arxitektura
- NestJS modullari domen bo'yicha; controller yupqa, biznes mantiq service'da.
- Har bir kirish DTO bilan tekshiriladi. Sxema o'zgarishi faqat Prisma migratsiyasi orqali.
- 3D va AI ishlari BullMQ navbatida, qayta urinishga chidamli (idempotent).
- Ariza holatlari: new, ready, approved, verified, meeting, paid; rejected va cancelled paid gacha. O'tishlar bitta joyda tekshiriladi.

## Xavfsizlik (majburiy)
- Ruxsat har so'rovda server tomonda tekshiriladi (egalik va rol).
- Telefon va aniq manzil uchrashuv kelishilguncha API javobida bo'lmaydi.
- Hujjatni faqat e'lon egasi ko'radi; qisqa muddatli havola; har ochilish AuditLog'ga.
- AI xizmatiga telefon va hujjat raqami yuborilmaydi.
- Rad etilgan yoki yakunlangan ariza hujjatlari 30 kundan keyin o'chadi.
- Telegram `initData` imzosi va muddati serverda tekshiriladi (rasmiy hujjat bo'yicha); mijozdan kelgan user ID'ga ishonilmaydi.
- Kirish, chat va arizaga rate limit.

## Yordamchi skill'lar
ecc:nestjs-patterns, ecc:prisma-patterns, ecc:postgres-patterns, ecc:api-design, ecc:security-review
