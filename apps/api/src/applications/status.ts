// Ariza holatlari bitta joyda (TZ "Ariza holatlari", REJA 5.1).
import type { ApplicationStatus } from '../generated/prisma/enums.js';

const NEXT: Record<ApplicationStatus, ApplicationStatus[]> = {
  new: ['ready', 'approved', 'rejected', 'cancelled'],
  ready: ['approved', 'rejected', 'cancelled'],
  // Uchrashuv ilovada kelishilmaydi (5.6 bekor): "Pulni oldim" to'g'ridan-to'g'ri `paid` qiladi.
  approved: ['verified', 'meeting', 'paid', 'rejected', 'cancelled'],
  verified: ['meeting', 'paid', 'rejected', 'cancelled'],
  meeting: ['paid', 'rejected', 'cancelled'],
  paid: [],
  rejected: [],
  cancelled: [],
};

/** `to` holatiga qaysi holatlardan o'tish mumkin: `updateMany` shartida ishlatiladi. */
export function from(to: ApplicationStatus): ApplicationStatus[] {
  return (Object.keys(NEXT) as ApplicationStatus[]).filter((status) => NEXT[status].includes(to));
}

/** Uy egasi maqullagan: hujjat faqat shu holatlarda so'raladi va ko'riladi, raqam ko'rinadi. */
export const AGREED: ApplicationStatus[] = ['approved', 'verified', 'meeting', 'paid'];
