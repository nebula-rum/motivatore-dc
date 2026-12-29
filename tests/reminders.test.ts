import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler } from "../functions/lib/handler.ts";
import { MailError, createMail, type Message } from "../functions/lib/mail.ts";
import { createVault } from "../functions/lib/vault.ts";
import { keyNotices } from "../web/src/notices.ts";
import { ME, OTHER, database, memoryStore } from "./helpers.ts";

async function setup() {
  const db = await database();
  const sent: Message[] = [];
  const state = { today: "2027-01-01", fail: 0 };
  const handle = createHandler({
    db, store: memoryStore().store, vault: createVault("a test secret that is long enough to be used"),
    garmin: () => { throw new Error("not used"); }, allowedOrigins: [], siteUrl: "https://site.test/x/",
    verifyUser: async (request) => request.headers.get("authorization"),
    now: () => new Date(`${state.today}T04:15:00Z`),
    mail: async (key, message) => {
      if (state.fail) throw new MailError(state.fail, "no");
      assert.equal(key, "re_invented_key");
      sent.push(message);
    },
  });
  const call = (method: string, path: string, headers: Record<string, string>, body?: object) =>
    handle(new Request(`https://api.test${path}`, { method, headers, body: body && JSON.stringify(body) }));
  const job = async (day: string) => {
    state.today = day;
    sent.length = 0;
    assert.equal((await call("POST", "/jobs/sync", { "x-neon-trigger-invocation-id": "1" })).status, 200);
    return sent.map((message) => `${message.to}: ${message.subject}`);
  };
  return { db, sent, state, call, job };
}

test("email is turned on only if a first email leaves", async () => {
  const { db, sent, state, call } = await setup();
  const connect = (key: string) => call("POST", "/connections/resend", { authorization: ME }, { key });
  assert.equal((await connect("not-a-key")).status, 422);
  for (const [status, answer] of [[401, 422], [403, 422], [500, 502]] as const) {
    state.fail = status;
    assert.equal((await connect("re_invented_key")).status, answer);
  }
  assert.equal((await db.query("select 1 from connections")).rows.length, 0);
  state.fail = 0;
  assert.equal((await connect(" re_invented_key ")).status, 200);
  assert.equal(sent[0]!.to, "me@site.test");
  assert.doesNotMatch((await db.query<any>("select secret from connections")).rows[0].secret, /invented/);
  assert.equal((await call("DELETE", "/connections/resend", { authorization: ME })).status, 200);
  assert.equal((await db.query("select 1 from connections")).rows.length, 0);
});

test("one email two weeks before, three days before and at the end, again after a new date", async () => {
  const { db, state, call, job } = await setup();
  await call("POST", "/connections/resend", { authorization: ME }, { key: "re_invented_key" });
  await db.query(`insert into key_dates (user_id, provider, expires_on) values
    ($1, 'esri', '2027-01-20'), ($1, 'garmin', '2027-12-01'), ($2, 'esri', '2027-01-20')`, [ME, OTHER]);

  assert.deepEqual(await job("2027-01-05"), []);
  state.fail = 500;
  assert.deepEqual(await job("2027-01-06"), []); // Resend was down: tried again at the next run
  state.fail = 0;
  assert.deepEqual(await job("2027-01-06"), ["me@site.test: La chiave di Esri scade tra 14 giorni, il 20 gennaio 2027"]);
  assert.deepEqual(await job("2027-01-10"), []);
  assert.deepEqual(await job("2027-01-19"), ["me@site.test: La chiave di Esri scade domani, 20 gennaio 2027"]);
  assert.deepEqual(await job("2027-01-20"), ["me@site.test: La chiave di Esri scade oggi"]);
  assert.deepEqual(await job("2027-02-20"), []);
  await db.query("update key_dates set expires_on = '2027-03-01' where user_id = $1 and provider = 'esri'", [ME]);
  assert.equal((await job("2027-02-20")).length, 1);
});

test("Resend client: what it sends, and refusals", async () => {
  const seen: any[] = [];
  const mail = (status: number) => createMail((async (url: any, init: any) => {
    seen.push([url, init.headers.authorization, JSON.parse(init.body)]);
    return new Response("{}", { status });
  }) as typeof fetch);
  await mail(200)("re_k", { to: "a@b.c", subject: "s", text: "t" });
  assert.deepEqual(seen[0], ["https://api.resend.com/emails", "Bearer re_k",
    { from: "Allenamento <onboarding@resend.dev>", to: ["a@b.c"], subject: "s", text: "t" }]);
  await assert.rejects(mail(403)("re_k", { to: "a@b.c", subject: "s", text: "t" }), MailError);
});

test("notices on the site", () => {
  const on = (today: string, day?: string) => keyNotices(["esri"], day ? { esri: day } : {}, today)[0];
  assert.match(on("2027-01-01")!, /Aggiungi la scadenza/);
  assert.equal(on("2027-01-01", "2027-01-16"), undefined);
  assert.match(on("2027-01-01", "2027-01-15")!, /tra 14 giorni, il 15 gennaio/);
  assert.match(on("2027-01-14", "2027-01-15")!, /scade domani\./);
  assert.match(on("2027-01-15", "2027-01-15")!, /scade oggi/);
  assert.match(on("2027-01-16", "2027-01-15")!, /è scaduta il 15 gennaio/);
  assert.deepEqual(keyNotices([], { garmin: "2020-01-01" }, "2027-01-01"), []);
});
