const nf = (digits: number) => new Intl.NumberFormat("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const num = (value: number, digits = 0) => nf(digits).format(value);
export const km = (metres: number | null) => (metres ? `${num(metres / 1000, 1)} km` : "–");
export const metres = (value: number | null) => (value === null ? "–" : `${num(value)} m`);
export const kg = (value: number) => `${num(value, 1)} kg`;

export function hours(seconds: number | null): string {
  if (!seconds) return "–";
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

// Days are plain YYYY-MM-DD strings; UTC is used only to count, never to show a time.
const utc = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`);
export const addDays = (day: string, n: number) => new Date(utc(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);
export const monday = (day: string) => addDays(day, -((utc(day).getUTCDay() + 6) % 7));
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const date = (day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  new Intl.DateTimeFormat("it-IT", { ...options, timeZone: "UTC" }).format(utc(day));
export const shortDate = (day: string) => date(day, { day: "numeric", month: "short" });

export type SportGroup = "bici" | "sci" | "forza" | "piedi" | "altro";
export const SPORTS: Record<SportGroup, string> = { bici: "Bici", sci: "Sci", forza: "Forza", piedi: "A piedi", altro: "Altro" };
/** Garmin has over a hundred activity types; these five are enough to filter by. */
export function sportGroup(sport: string): SportGroup {
  if (/cycling|biking|ride|bmx|cyclocross/.test(sport)) return "bici";
  if (/ski|snow/.test(sport)) return "sci";
  if (/strength|yoga|pilates|cardio|hiit|mobility/.test(sport)) return "forza";
  if (/run|walk|hik|mountaineering/.test(sport)) return "piedi";
  return "altro";
}

/** Weight without the daily noise: each weigh-in moves the line by a tenth, more after a gap. */
export function trend(points: { day: string; kg: number }[]): number[] {
  let level = points[0]?.kg ?? 0;
  return points.map((point, i) => {
    const gap = i ? Math.max(1, daysBetween(points[i - 1]!.day, point.day)) : 0;
    level += (point.kg - level) * (1 - 0.9 ** gap);
    return level;
  });
}

/** One weigh-in a day: a value typed by hand wins over Garmin's. */
export function onePerDay<T extends { day: string; source: string }>(weights: T[]): T[] {
  const byDay = new Map<string, T>();
  for (const w of weights) if (!byDay.has(w.day) || w.source === "manual") byDay.set(w.day, w);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Text from Garmin or typed by a person, made safe to place in HTML. */
export const esc = (text: unknown) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
