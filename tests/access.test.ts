import assert from "node:assert/strict";
import { test } from "node:test";
import { ME, OTHER, as, database } from "./helpers.ts";

test("each person reads and changes only their own rows", async () => {
  const db = await database();
  for (const user of [ME, OTHER]) {
    await db.query(
      `insert into activities (user_id, source_id, name, sport, start_time, start_local)
       values ($1, '1', 'Giro', 'gravel_cycling', now(), now())`, [user]);
    await db.query("insert into daily_metrics (user_id, day, steps) values ($1, '2026-12-01', 1)", [user]);
    await db.query("insert into sync_runs (user_id) values ($1)", [user]);
    await as(db, user, "insert into weights (day, kg) values ('2026-12-01', 100)");
  }
  for (const table of ["activities", "weights", "daily_metrics", "sync_runs"]) {
    const seen = await as(db, ME, `select user_id from ${table}`);
    assert.deepEqual(seen.rows, [{ user_id: ME }], table);
    assert.equal((await as(db, "", `select * from ${table}`)).rows.length, 0, `${table} without a user`);
  }
  assert.equal((await as(db, ME, "update activities set note = 'x' returning id")).rows.length, 1);
  assert.equal((await as(db, ME, "delete from weights returning id")).rows.length, 1);
  assert.equal((await db.query("select * from weights")).rows.length, 1);
});

test("the website cannot write what belongs to the sync", async () => {
  const db = await database();
  await db.query("insert into weights (user_id, day, kg, source) values ($1, '2026-12-01', 100, 'garmin')", [ME]);
  await assert.rejects(as(db, ME, "update activities set distance_m = 1"), /permission denied/);
  await assert.rejects(as(db, ME, "insert into activities (user_id) values ('x')"), /permission denied/);
  await assert.rejects(as(db, ME, "insert into weights (user_id, day, kg) values ('x', '2026-12-02', 90)"), /permission denied/);
  await assert.rejects(as(db, ME, "select * from sync_state"), /permission denied/);
  assert.equal((await as(db, ME, "delete from weights returning id")).rows.length, 0);
});

test("saving a weight twice on one day replaces it", async () => {
  const db = await database();
  for (const kg of [105, 104.4]) {
    await as(db, ME, `insert into weights (day, kg) values ('2026-12-28', $1)
      on conflict (user_id, day, source) do update set day = excluded.day, kg = excluded.kg`, [kg]);
  }
  const { rows } = await as(db, ME, "select kg from weights");
  assert.deepEqual(rows, [{ kg: "104.40" }]);
});

test("profile and connections: own rows only, and the key is never readable", async () => {
  const db = await database();
  const save = (user: string, columns: string, values: string) => as(db, user,
    `insert into profiles (${columns}) values (${values}) on conflict (user_id) do update set
     ${columns.split(",").map((c) => `${c} = excluded.${c}`).join(",")}`);
  await save(ME, "display_name,goal_kg", "'Io',90");
  await save(ME, "avatar", "'data:image/jpeg;base64,AAAA'");
  await save(OTHER, "display_name", "'Altro'");
  const mine = await as(db, ME, "select display_name, goal_kg, avatar from profiles");
  assert.deepEqual(mine.rows, [{ display_name: "Io", goal_kg: "90.00", avatar: "data:image/jpeg;base64,AAAA" }]);
  await assert.rejects(save(ME, "avatar", "'https://evil.test/x.png'"), /check constraint/);
  await save(ME, "arcgis_key", "'AAPT-invented.key_0123456789'");
  assert.deepEqual((await as(db, ME, "select arcgis_key from profiles")).rows, [{ arcgis_key: "AAPT-invented.key_0123456789" }]);
  await assert.rejects(save(ME, "arcgis_key", "'not a key &x=1 0123456789'"), /check constraint/);
  await assert.rejects(as(db, ME, `insert into profiles (user_id) values ('${OTHER}')`), /permission denied/);

  await db.query("insert into connections (user_id, provider, secret) values ($1, 'garmin', 'x'), ($2, 'garmin', 'y')", [ME, OTHER]);
  assert.equal((await as(db, ME, "select provider, connected_at from connections")).rows.length, 1);
  for (const sql of ["select secret from connections", "select * from connections", "delete from connections",
    "insert into connections (user_id, provider, secret) values ('x', 'garmin', 'z')"])
    await assert.rejects(as(db, ME, sql), /permission denied/);
});

test("key dates: own rows only, and the record of emails is not writable", async () => {
  const db = await database();
  const save = (user: string, day: string) => as(db, user, `insert into key_dates (provider, expires_on) values ('esri', $1)
    on conflict (user_id, provider) do update set provider = excluded.provider, expires_on = excluded.expires_on`, [day]);
  await save(OTHER, "2027-05-01");
  await save(ME, "2027-01-01");
  await save(ME, "2027-12-01");
  assert.deepEqual((await as(db, ME, "select expires_on::text as day from key_dates")).rows, [{ day: "2027-12-01" }]);
  await assert.rejects(as(db, ME, "update key_dates set reminded = 'x'"), /permission denied/);
  await as(db, ME, "delete from key_dates");
  assert.deepEqual((await db.query("select user_id from key_dates")).rows, [{ user_id: OTHER }]);
});
