import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { Encoder, Profile } from "@garmin/fitsdk";
import { zipSync } from "fflate";
import type { Store } from "../functions/lib/sync.ts";

export const ME = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";

/** A real Postgres in memory, with the pieces Neon normally provides. */
export async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anonymous; create role authenticated;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.user_id() returns text language sql stable
      as $$ select nullif(current_setting('test.uid', true), '') $$;
    create schema neon_auth; create table neon_auth."user" (id uuid, email text);
    insert into neon_auth."user" values ('${ME}', 'me@site.test'), ('${OTHER}', 'other@site.test');`);
  const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
  await db.exec(schema);
  await db.exec(schema); // must be safe to run twice
  return db;
}

/** Runs statements the way the Data API does: as `authenticated`, with one user's token. */
export async function as(db: PGlite, user: string, sql: string, params: unknown[] = []) {
  await db.exec(`set role authenticated; set test.uid = '${user}'`);
  try {
    return await db.query<any>(sql, params);
  } finally {
    await db.exec("reset role; reset test.uid");
  }
}

export function memoryStore() {
  const files = new Map<string, Uint8Array>();
  const store: Store = {
    put: async (key, body) => void files.set(key, body),
    get: async (key) => files.get(key) ?? null,
  };
  return { files, store };
}

export function fit({ points = 5000, gps = true } = {}) {
  const encoder = new Encoder();
  const start = Date.UTC(2026, 11, 5, 8);
  encoder.onMesg(Profile.MesgNum.FILE_ID!, { type: "activity", manufacturer: "garmin", timeCreated: new Date(start) } as any);
  for (let i = 0; i < points; i++) {
    encoder.onMesg(Profile.MesgNum.RECORD!, {
      timestamp: new Date(start + i * 1000),
      distance: i * 6,
      enhancedAltitude: 300 + i / 10,
      heartRate: 130,
      ...(gps && { positionLat: Math.round((45.8 + i * 1e-5) * (2 ** 31 / 180)), positionLong: Math.round(9.1 * (2 ** 31 / 180)) }),
    } as any);
  }
  return encoder.close();
}
export const zipped = (bytes: Uint8Array) => zipSync({ "1_ACTIVITY.fit": bytes });
