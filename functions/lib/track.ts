import { Decoder, Stream } from "@garmin/fitsdk";

/** One column per measure; index i of every column is the same moment. */
export interface Track {
  time_s: number[];
  distance_m: (number | null)[];
  altitude_m: (number | null)[];
  speed_mps: (number | null)[];
  heart_rate: (number | null)[];
  power_w: (number | null)[];
  lat: (number | null)[];
  lng: (number | null)[];
}

const MAX_POINTS = 2000;
const DEGREES = 180 / 2 ** 31;

/** Decodes a FIT file into a track light enough for a phone. Null when it holds no samples. */
export function trackFromFit(bytes: Uint8Array): Track | null {
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  if (!decoder.isFIT()) return null;
  const { messages } = decoder.read();
  const records = ((messages.recordMesgs ?? []) as unknown as Record<string, unknown>[])
    .filter((record) => record.timestamp instanceof Date);
  if (records.length < 2) return null;

  const start = (records[0]!.timestamp as Date).getTime();
  const sample = thin(records, MAX_POINTS);
  const column = (digits: number, ...fields: string[]) =>
    sample.map((record) => {
      const value = fields.map((field) => record[field]).find((v) => typeof v === "number") as number | undefined;
      return value === undefined ? null : Number(value.toFixed(digits));
    });
  const degrees = (field: string) =>
    sample.map((record) => (typeof record[field] === "number" ? Number((record[field] * DEGREES).toFixed(6)) : null));

  return {
    time_s: sample.map((record) => Math.round(((record.timestamp as Date).getTime() - start) / 1000)),
    distance_m: column(0, "distance"),
    altitude_m: column(1, "enhancedAltitude", "altitude"),
    speed_mps: column(2, "enhancedSpeed", "speed"),
    heart_rate: column(0, "heartRate"),
    power_w: column(0, "power"),
    lat: degrees("positionLat"),
    lng: degrees("positionLong"),
  };
}

export const hasGps = (track: Track) => track.lat.some((value) => value !== null);

/** Keeps at most `max` evenly spaced items, always with the first and the last. */
export function thin<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => items[Math.round(i * step)]!);
}
