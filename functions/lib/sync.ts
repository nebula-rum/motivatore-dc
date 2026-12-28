import { gzipSync } from "node:zlib";
import { GarminError, sleep, type Garmin } from "./garmin.ts";
import { hasGps, trackFromFit } from "./track.ts";

export interface Db {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
}
export interface Store {
  put(key: string, body: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
}
export interface SyncOptions {
  db: Db;
  store: Store;
  garmin: Garmin;
  userId: string;
  now?: () => Date;
  /** Stop starting new downloads after this long. The next run carries on. */
  budgetMs?: number;
  pauseMs?: number;
}
export interface SyncResult {
  status: "ok" | "partial" | "failed" | "busy";
  message: string | null;
  filesLeft: number;
}

const PAGE = 100;
const MAX_FILE_ATTEMPTS = 3;
const DAY = 86_400_000;

export const trackKey = (userId: string, id: string) => `${userId}/${id}.track.json.gz`;
export const fitKey = (userId: string, id: string) => `${userId}/${id}.fit`;

export async function runSync(options: SyncOptions): Promise<SyncResult> {
  const { db, userId } = options;
  // A run that died without finishing must not block the next ones.
  await db.query(
    `update sync_runs set status = 'failed', finished_at = now(), message = 'Interrotta'
     where user_id = $1 and status = 'running' and started_at < now() - interval '15 minutes'`,
    [userId],
  );
  const started = await db.query(
    `insert into sync_runs (user_id) values ($1)
     on conflict (user_id) where status = 'running' do nothing returning id`,
    [userId],
  );
  if (!started.rows.length) return { status: "busy", message: null, filesLeft: 0 };

  // Each part stands alone: a problem with sleep data must not stop the rides.
  const problems: string[] = [];
  let worked = 0;
  for (const [label, step] of [
    ["attività", syncActivities],
    ["peso", syncWeights],
    ["dati giornalieri", syncDaily],
    ["tracce", syncFiles],
  ] as const) {
    try {
      const problem = await step(options);
      worked++;
      if (problem) problems.push(`${label}: ${problem}`);
    } catch (error) {
      problems.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      // Without a valid key nothing else can work.
      if (error instanceof GarminError && [401, 403].includes(error.status) && !worked) break;
    }
  }

  const left = await db.query(
    "select count(*)::int as n from activities where user_id = $1 and file_status = 'pending'",
    [userId],
  );
  const result: SyncResult = {
    status: problems.length === 0 ? "ok" : worked ? "partial" : "failed",
    message: problems.join("; ").slice(0, 1000) || null,
    filesLeft: left.rows[0].n,
  };
  await db.query(
    "update sync_runs set status = $2, message = $3, files_left = $4, finished_at = now() where id = $1",
    [started.rows[0].id, result.status, result.message, result.filesLeft],
  );
  return result;
}

type Row = Record<string, any>;
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

async function syncActivities({ db, garmin, userId, pauseMs = 300 }: SyncOptions): Promise<string | void> {
  const state = await db.query("select history_complete from sync_state where user_id = $1", [userId]);
  const query: Record<string, string | number> = { limit: PAGE };
  if (state.rows[0]?.history_complete) {
    // Look back two weeks, so late uploads and renamed activities are picked up too.
    const latest = await db.query("select max(start_time) as t from activities where user_id = $1", [userId]);
    if (latest.rows[0].t) query.startDate = isoDay(new Date(new Date(latest.rows[0].t).getTime() - 14 * DAY));
  }

  let skipped = 0;
  for (let start = 0; ; start += PAGE) {
    const page = ((await garmin.json("/activitylist-service/activities/search/activities", { ...query, start })) ??
      []) as Row[];
    if (!Array.isArray(page)) throw new Error("risposta inattesa da Garmin");
    for (const item of page) {
      const local = timestamp(item.startTimeLocal);
      const utc = timestamp(item.startTimeGMT) ?? local;
      if (!item.activityId || !local || !utc) {
        skipped++;
        continue;
      }
      await db.query(
        `insert into activities (user_id, source_id, name, sport, start_time, start_local, duration_s, moving_s,
           distance_m, ascent_m, descent_m, avg_speed_mps, avg_hr, max_hr, avg_power_w, calories)
         values ($1, $2, $3, $4, $5::timestamptz, $6::timestamp, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         on conflict (user_id, source, source_id) do update set
           name = excluded.name, sport = excluded.sport, start_time = excluded.start_time,
           start_local = excluded.start_local, duration_s = excluded.duration_s, moving_s = excluded.moving_s,
           distance_m = excluded.distance_m, ascent_m = excluded.ascent_m, descent_m = excluded.descent_m,
           avg_speed_mps = excluded.avg_speed_mps, avg_hr = excluded.avg_hr, max_hr = excluded.max_hr,
           avg_power_w = excluded.avg_power_w, calories = excluded.calories`,
        [
          userId, String(item.activityId), String(item.activityName || "Attività"),
          String(item.activityType?.typeKey ?? "other"), `${utc}Z`, local,
          number(item.duration), number(item.movingDuration), number(item.distance), number(item.elevationGain),
          number(item.elevationLoss), number(item.averageSpeed), number(item.averageHR), number(item.maxHR),
          number(item.avgPower), number(item.calories),
        ],
      );
    }
    if (page.length < PAGE) break;
    await sleep(pauseMs);
  }
  await db.query(
    `insert into sync_state (user_id, history_complete) values ($1, true)
     on conflict (user_id) do update set history_complete = true`,
    [userId],
  );
  if (skipped) return `${skipped} senza orario di inizio, saltate`;
}

/** Garmin writes "2026-12-05 08:12:33"; anything else is refused rather than guessed. */
function timestamp(value: unknown): string | null {
  const match = typeof value === "string" && /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)/.exec(value);
  return match ? `${match[1]}T${match[2]}` : null;
}

async function syncWeights({ db, garmin, userId, now = () => new Date() }: SyncOptions) {
  const known = await db.query("select 1 from weights where user_id = $1 and source = 'garmin' limit 1", [userId]);
  const years = known.rows.length ? 0 : 5;
  const today = now().getTime();
  // One request a year on the first run, then only the last month.
  for (let year = 0; year <= Math.max(0, years - 1); year++) {
    const to = isoDay(new Date(today - year * 365 * DAY));
    const from = isoDay(new Date(today - (years ? (year + 1) * 365 : 30) * DAY));
    const answer = (await garmin.json(`/weight-service/weight/range/${from}/${to}`, { includeAll: "true" })) as Row | null;
    for (const entry of answer?.dailyWeightSummaries ?? []) {
      const grams = number(entry.latestWeight?.weight);
      const day = entry.summaryDate ?? entry.latestWeight?.calendarDate;
      if (!grams || grams < 30_000 || grams > 300_000 || !/^\d{4}-\d\d-\d\d$/.test(day)) continue;
      await db.query(
        `insert into weights (user_id, day, kg, source) values ($1, $2, $3, 'garmin')
         on conflict (user_id, day, source) do update set kg = excluded.kg`,
        [userId, day, (grams / 1000).toFixed(2)],
      );
    }
  }
}

async function syncDaily({ db, garmin, userId, now = () => new Date() }: SyncOptions) {
  const known = await db.query("select 1 from daily_metrics where user_id = $1 limit 1", [userId]);
  const windows = known.rows.length ? 1 : 6; // six months at first, then the last 30 days
  for (let i = 0; i < windows; i++) {
    const endDate = isoDay(new Date(now().getTime() - i * 30 * DAY));
    const startDate = isoDay(new Date(now().getTime() - (i * 30 + 29) * DAY));
    const days = (await garmin.json("/usersummary-service/v2/dailysummaries", { startDate, endDate })) as Row | null;
    for (const day of rows(days)) {
      await saveDay(db, userId, day.calendarDate, {
        resting_hr: pick(day, "restingHeartRate"),
        steps: pick(day, "totalSteps", "steps"),
      });
    }
    const nights = await garmin.json("/sleep-service/sleep/dailySleepSummariesByDate", { startDate, endDate });
    for (const night of rows(nights as Row | null)) {
      const sleepDay = night.dailySleepDTO ?? night;
      await saveDay(db, userId, sleepDay.calendarDate, {
        sleep_s: pick(sleepDay, "sleepTimeSeconds", "totalSleepSeconds"),
        sleep_score: pick(sleepDay.sleepScores?.overall ?? sleepDay, "value", "sleepScore", "overallSleepScore"),
      });
    }
  }
}

const rows = (answer: Row | null): Row[] => (Array.isArray(answer) ? answer : (answer?.data ?? []));

/** First of `names` found in the object or one level down, where Garmin groups fields by topic. */
function pick(source: Row, ...names: string[]): number | null {
  for (const holder of [source, ...Object.values(source).filter((v) => v && typeof v === "object")]) {
    for (const name of names) {
      const value = number(holder[name]);
      if (value !== null) return Math.round(value);
    }
  }
  return null;
}

async function saveDay(db: Db, userId: string, day: unknown, values: Record<string, number | null>) {
  const columns = Object.keys(values).filter((column) => values[column] !== null);
  if (!columns.length || typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day)) return;
  await db.query(
    `insert into daily_metrics (user_id, day, ${columns.join(", ")})
     values ($1, $2, ${columns.map((_, i) => `$${i + 3}`).join(", ")})
     on conflict (user_id, day) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}`,
    [userId, day, ...columns.map((column) => values[column])],
  );
}

async function syncFiles({ db, store, garmin, userId, budgetMs = 240_000, pauseMs = 300 }: SyncOptions) {
  const deadline = Date.now() + budgetMs;
  const pending = await db.query(
    `select id, source_id from activities where user_id = $1 and file_status = 'pending'
     order by start_time desc limit 200`,
    [userId],
  );
  let failed = 0;
  for (const activity of pending.rows) {
    if (Date.now() > deadline) break;
    try {
      const fit = await garmin.fitFile(activity.source_id);
      const track = fit && trackFromFit(fit);
      if (fit) await store.put(fitKey(userId, activity.id), fit);
      if (track) await store.put(trackKey(userId, activity.id), gzipSync(JSON.stringify(track)));
      await db.query("update activities set file_status = $2, has_gps = $3 where id = $1", [
        activity.id, track ? "stored" : "none", track ? hasGps(track) : false,
      ]);
    } catch (error) {
      // These concern the whole account, not this file: stop, and leave it for the next run.
      if (error instanceof GarminError && [401, 403, 429].includes(error.status)) throw error;
      failed++;
      await db.query(
        `update activities set file_attempts = file_attempts + 1,
           file_status = case when file_attempts + 1 >= $2 then 'failed' else 'pending' end
         where id = $1`,
        [activity.id, MAX_FILE_ATTEMPTS],
      );
    }
    await sleep(pauseMs);
  }
  if (failed) return `${failed} file non leggibili`;
}
