---
name: tour-3d
description: 3D tur, KIRI Engine API, Gaussian splatting, xona videosi olish yoki 3D navbati ustida ishlaganda (REJA.md 1 va 3-bosqich) ishlatiladi.
---

# 3D tur

- API chaqiruvi yozishdan oldin KIRI'ning rasmiy hujjatini o'qi. Endpoint, limit va narxni xotiradan yozma; API sinov bosqichida.
- Har skan pullik: qayta yuborishdan oldin mavjud jobId ni tekshir. Pullik skanni foydalanuvchi ruxsatisiz boshlama.
- API kalit faqat `.env` da, mobil ilovaga tushmaydi.
- Butun kvartira uchun bitta video va bitta skan (TZ'dan farq). Cheklov: 3 daqiqa, 1920×1080.
- Asl video darhol saqlanadi; 3D chiqmasa e'lon video bilan ishlaydi.
- 3D ish BullMQ navbatida, qayta urinish ikki marta pul yechmasligi kerak.
- Sinovda oyna, ko'zgu va oq devor xatolarini hamda telefondagi yuklanish vaqtini yoz.
- Videoda uy raqami va oila rasmlari bo'lmasin; sinov videolari egasining roziligi bilan.
