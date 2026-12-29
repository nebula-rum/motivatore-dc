import type { KeyDates, KeyProvider } from "./api.ts";
import { date, daysBetween } from "./format.ts";

export const KEY_NAMES: Record<KeyProvider, string> = { garmin: "Garmin", esri: "Esri" };
const EARLY = 14;

/** What to tell about the keys in use: expired, about to expire, or with no date to warn from. */
export function keyNotices(inUse: KeyProvider[], dates: KeyDates, today: string): string[] {
  return inUse.flatMap((provider) => {
    const name = KEY_NAMES[provider], day = dates[provider];
    if (!day) return `Aggiungi la scadenza della chiave di ${name}, così il sito può avvisarti in tempo.`;
    const left = daysBetween(today, day);
    if (left > EARLY) return [];
    const full = date(day, { day: "numeric", month: "long" });
    if (left < 0) return `La chiave di ${name} è scaduta il ${full}. Creane una nuova.`;
    return `La chiave di ${name} scade ${left === 0 ? "oggi" : left === 1 ? "domani" : `tra ${left} giorni, il ${full}`}. Creane una nuova.`;
  });
}
