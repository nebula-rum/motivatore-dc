import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { GarminError, createGarmin, type Garmin } from "../functions/lib/garmin.ts";
import { createHandler, type Deps } from "../functions/lib/handler.ts";
import { runSync, trackKey } from "../functions/lib/sync.ts";
import { trackFromFit } from "../functions/lib/track.ts";
import { createVault } from "../functions/lib/vault.ts";
import { ME, OTHER, database, fit, memoryStore, zipped } from "./helpers.ts";

const activity = (id: number, day = "05") => ({
  activityId: id, activityName: `Giro ${id}`, activityType: { typeKey: "gravel_cycling" },
  startTimeLocal: `2026-12-${day} 09:00:00`, startTimeGMT: `2026-12-${day} 08:00:00`,
  distance: 30000, duration: 6000, elevationGain: 400, averageHR: 131.4,
});

function fakeGarmin(list: object[], overrides: Partial<Garmin> = {}) {
  const calls: [string, Record<string, string | number> | undefined][] = [];
  const garmin: Garmin = {
    check: async () => {},
    async json(path, query) {
      calls.push([path, query]);
      if (path.includes("/activities/")) return list.slice(Number(query!.start), Number(query!.start) + 100);
      if (path.includes("/weight-service/"))
        return { dailyWeightSummaries: [{ summaryDate: "2026-12-20", latestWeight: { weight: 104600 } }] };
      if (path.includes("dailysummaries"))
        return { data: [{ calendarDate: "2026-12-20", heartRate: { restingHeartRate: 58 }, movement: { totalSteps: 4200 } }] };
      if (path.includes("sleep"))
        return [{ calendarDate: "2026-12-20", sleepTimeSeconds: 25200, sleepScores: { overall: { value: 71 } } }];
      return null;
    },
    fitFile: async () => fit({ points: 50 }),
    ...overrides,
  };
  return { garmin, calls };
}
const now = () => new Date("2026-12-28T12:00:00Z");
const run = (db: any, store: any, garmin: Garmin, extra = {}) =>
  runSync({ db, store, garmin, userId: ME, now, pauseMs: 0, ...extra });

test("first sync brings in the whole history, the next only recent days", async () => {
  const db = await database();
  const { store, files } = memoryStore();
  const { garmin, calls } = fakeGarmin(Array.from({ length: 130 }, (_, i) => activity(i + 1)));

  assert.deepEqual(await run(db, store, garmin), { status: "ok", message: null, filesLeft: 0 });
  const rows = (await db.query<any>("select * from activities")).rows;
  assert.equal(rows.length, 130);
  assert.equal(files.size, 260);
  assert.equal(rows[0].start_time.toISOString(), "2026-12-05T08:00:00.000Z");
  assert.ok(rows.every((r) => r.has_gps && r.file_status === "stored"));
  assert.deepEqual((await db.query("select kg from weights")).rows, [{ kg: "104.60" }]);
  const { rows: [day] } = await db.query<any>("select resting_hr, steps, sleep_s, sleep_score from daily_metrics");
  assert.deepEqual(day, { resting_hr: 58, steps: 4200, sleep_s: 25200, sleep_score: 71 });

  await db.query("update activities set note = 'gambe pesanti'");
  calls.length = 0;
  await run(db, store, garmin);
  assert.equal(calls[0]![1]!.startDate, "2026-11-21");
  assert.equal((await db.query("select 1 from activities where note = 'gambe pesanti'")).rows.length, 130);
});

test("a failed health request does not stop the rides", async () => {
  const db = await database();
  const { store } = memoryStore();
  const { garmin } = fakeGarmin([activity(1)]);
  const json = garmin.json;
  garmin.json = async (path, q) => {
    if (path.includes("sleep")) throw new GarminError(400, path);
    return json(path, q);
  };
  const result = await run(db, store, garmin);
  assert.equal(result.status, "partial");
  assert.match(result.message!, /dati giornalieri: .*400/);
  assert.equal((await db.query("select 1 from activities where file_status = 'stored'")).rows.length, 1);
});

test("an expired key is reported and nothing else is tried", async () => {
  const db = await database();
  const { garmin, calls } = fakeGarmin([], {});
  garmin.json = async (path) => { calls.push([path, undefined]); throw new GarminError(401, "la chiave personale"); };
  const result = await run(db, memoryStore().store, garmin);
  assert.equal(result.status, "failed");
  assert.equal(calls.length, 1);
});

test("files: rate limits wait for the next run, broken files give up after three tries", async () => {
  const db = await database();
  const { store } = memoryStore();
  const limited = fakeGarmin([activity(1)], { fitFile: async () => { throw new GarminError(429, "x"); } });
  assert.equal((await run(db, store, limited.garmin)).filesLeft, 1);
  assert.equal((await db.query<any>("select file_attempts as n from activities")).rows[0].n, 0);

  const broken = fakeGarmin([activity(1)], { fitFile: async () => { throw new Error("bad zip"); } });
  for (let i = 0; i < 3; i++) await run(db, store, broken.garmin);
  assert.equal((await db.query<any>("select file_status as s from activities")).rows[0].s, "failed");
});

test("the time budget leaves the rest for the next run", async () => {
  const db = await database();
  const { garmin } = fakeGarmin([activity(1), activity(2)]);
  assert.equal((await run(db, memoryStore().store, garmin, { budgetMs: -1 })).filesLeft, 2);
});

test("only one sync runs at a time, and a dead one is cleared", async () => {
  const db = await database();
  const { garmin } = fakeGarmin([]);
  await db.query("insert into sync_runs (user_id) values ($1)", [ME]);
  assert.equal((await run(db, memoryStore().store, garmin)).status, "busy");
  await db.query("update sync_runs set started_at = now() - interval '1 hour'");
  assert.equal((await run(db, memoryStore().store, garmin)).status, "ok");
});

test("tracks are thinned and keep position, or say there is none", () => {
  const track = trackFromFit(fit())!;
  assert.equal(track.time_s.length, 2000);
  assert.equal(track.time_s.at(-1), 4999);
  assert.equal(track.distance_m.at(-1), 4999 * 6);
  assert.ok(Math.abs(track.lat[0]! - 45.8) < 1e-5);
  assert.ok(trackFromFit(fit({ points: 10, gps: false }))!.lat.every((v) => v === null));
  assert.equal(trackFromFit(new Uint8Array([1, 2, 3])), null);
});

test("Garmin client: key exchange, renewal on 401, retry on 429, unzip", async () => {
  const seen: string[] = [];
  const answers = [
    new Response("t1"), new Response("", { status: 401 }), new Response("t2"),
    new Response("", { status: 429 }), Response.json([1]), new Response(zipped(fit({ points: 3 })) as any),
    new Response("", { status: 404 }),
  ];
  const garmin = createGarmin("KEY", (async (_url: any, init: any) => {
    seen.push(init.headers.Authorization);
    return answers.shift()!;
  }) as typeof fetch, 0);
  assert.deepEqual(await garmin.json("/x"), [1]);
  assert.deepEqual(seen, ["ApiKey KEY", "Bearer t1", "ApiKey KEY", "Bearer t2", "Bearer t2"]);
  assert.equal(trackFromFit((await garmin.fitFile("12"))!)!.time_s.length, 3);
  assert.equal(await garmin.fitFile("13"), null);
  await assert.rejects(garmin.fitFile("../x"), /activity id/);
});

const SECRET = "a test secret that is long enough to be used";
async function api(garmin: (key: string) => Garmin, extra: Partial<Deps> = {}) {
  const db = await database();
  const { store } = memoryStore();
  const handle = createHandler({
    db, store, garmin, vault: createVault(SECRET), allowedOrigins: ["https://site.test"],
    verifyUser: async (request) => request.headers.get("authorization"),
    mail: async () => { throw new Error("no email expected"); }, siteUrl: "https://site.test/x/", ...extra,
  });
  const call = (method: string, path: string, headers = {}, body?: object) =>
    handle(new Request(`https://api.test${path}`, { method, headers, body: body && JSON.stringify(body) }));
  return { db, store, call };
}
const scheduled = { "x-neon-trigger-invocation-id": "1" };

test("API: who may call what", async () => {
  const { garmin } = fakeGarmin([activity(1)]);
  const { db, store, call } = await api(() => garmin);

  assert.equal((await call("POST", "/jobs/sync")).status, 401);
  assert.equal((await call("POST", "/sync")).status, 401);
  assert.equal((await call("POST", "/connections/garmin", {}, { key: "KEY-OF-ME" })).status, 401);
  assert.equal((await call("POST", "/connections/garmin", { authorization: ME }, { key: "KEY-OF-ME" })).status, 200);
  assert.equal((await call("POST", "/sync", { authorization: OTHER })).status, 409);
  assert.deepEqual(await (await call("POST", "/jobs/sync", scheduled)).json(), ["ok"]);

  const id = (await db.query<any>("select id from activities")).rows[0].id;
  const mine = await call("GET", `/activities/${id}/track`, { authorization: ME, origin: "https://site.test" });
  assert.equal(mine.headers.get("access-control-allow-origin"), "https://site.test");
  assert.deepEqual(await mine.json(), JSON.parse(gunzipSync((await store.get(trackKey(ME, id)))!).toString()));
  assert.equal((await call("GET", `/activities/${id}/track`, { authorization: OTHER })).status, 404);
  assert.equal((await call("GET", "/activities/zzz/track", { authorization: ME })).status, 404);
  const elsewhere = await call("OPTIONS", "/sync", { origin: "https://evil.test" });
  assert.equal(elsewhere.headers.get("access-control-allow-origin"), null);
});

test("Garmin keys: checked, encrypted, used for their owner only, forgotten on disconnect", async () => {
  const used: string[] = [];
  const { db, call } = await api((key) => {
    used.push(key);
    const { garmin } = fakeGarmin([activity(1)]);
    garmin.check = async () => { if (key.startsWith("BAD")) throw new GarminError(401, "la chiave personale"); };
    return garmin;
  });
  const connect = (user: string, key: unknown) => call("POST", "/connections/garmin", { authorization: user }, { key });

  for (const wrong of ["", "short", "two words here", 12345678]) assert.equal((await connect(ME, wrong)).status, 422);
  assert.equal(used.length, 0);
  const refused = await connect(ME, "BAD-KEY-1");
  assert.equal(refused.status, 422);
  assert.match((await refused.json()).error, /non accetta/);
  assert.equal((await db.query("select 1 from connections")).rows.length, 0);

  await connect(ME, " KEY-OF-ME ");
  await connect(OTHER, "KEY-OF-OTHER");
  const { rows } = await db.query<any>("select user_id, secret from connections order by connected_at");
  assert.ok(rows.every((r) => !Buffer.from(r.secret, "base64").toString("latin1").includes("KEY-OF")));

  used.length = 0;
  assert.deepEqual(await (await call("POST", "/jobs/sync", scheduled)).json(), ["ok", "ok"]);
  assert.deepEqual(used, ["KEY-OF-ME", "KEY-OF-OTHER"]);
  assert.equal((await db.query("select 1 from activities")).rows.length, 2);

  // A sealed key copied onto someone else's row does not open, and does not stop the others.
  await db.query("update connections set secret = $1 where user_id = $2", [rows[1].secret, ME]);
  assert.deepEqual(await (await call("POST", "/jobs/sync", scheduled)).json(), ["unreadable key", "ok"]);
  assert.equal((await call("POST", "/sync", { authorization: ME })).status, 409);
  assert.equal(createVault(`${SECRET} changed`).open(rows[1].secret, `${OTHER}:garmin`), null);

  assert.equal((await call("DELETE", "/connections/garmin", { authorization: ME })).status, 200);
  assert.deepEqual((await db.query("select user_id from connections")).rows, [{ user_id: OTHER }]);
  assert.equal((await db.query("select 1 from activities where user_id = $1", [ME])).rows.length, 1);
});
