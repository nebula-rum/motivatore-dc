import { gunzipSync } from "node:zlib";
import { runSync, trackKey, type Db, type Store } from "./sync.ts";
import { GarminError, type Garmin } from "./garmin.ts";
import { MailError, type SendMail } from "./mail.ts";
import { emailOf, mailOwner, sendReminders } from "./reminders.ts";
import type { Vault } from "./vault.ts";

export interface Deps {
  db: Db;
  store: Store;
  garmin: (key: string) => Garmin;
  vault: Vault;
  mail: SendMail;
  siteUrl: string;
  now?: () => Date;
  /** The signed-in user's id, or null when the token is missing or invalid. */
  verifyUser: (request: Request) => Promise<string | null>;
  allowedOrigins: string[];
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function createHandler(deps: Deps) {
  const { db, vault } = deps;
  const owner = (userId: string) => `${userId}:garmin`;
  const sync = (userId: string, key: string, budgetMs: number) =>
    runSync({ db, store: deps.store, garmin: deps.garmin(key), userId, budgetMs });

  /** The schedule's call: everyone with Garmin connected, one after the other. */
  async function syncEveryone() {
    const { rows } = await db.query("select user_id, secret from connections where provider = 'garmin' order by connected_at");
    const results: string[] = [];
    for (const { user_id, secret } of rows) {
      const key = vault.open(secret, owner(user_id));
      try {
        results.push(key ? (await sync(user_id, key, 240_000 / rows.length)).status : "unreadable key");
      } catch (error) {
        console.error(error); // one person's problem must not stop the others
        results.push("error");
      }
    }
    return results;
  }

  async function connectGarmin(request: Request, userId: string): Promise<Response> {
    const body = await request.json().catch(() => null);
    const key = typeof body?.key === "string" ? body.key.trim() : "";
    if (!/^[\x21-\x7e]{8,4096}$/.test(key)) return problem(422, "Questa non sembra una chiave di Garmin.");
    try {
      await deps.garmin(key).check();
    } catch (error) {
      if (error instanceof GarminError && error.status < 500 && error.status !== 429)
        return problem(422, "Garmin non accetta questa chiave. Controlla di averla copiata tutta.");
      console.error(error);
      return problem(502, "Garmin non risponde. Riprova tra qualche minuto.");
    }
    await db.query(
      `insert into connections (user_id, provider, secret) values ($1, 'garmin', $2)
       on conflict (user_id, provider) do update set secret = excluded.secret, connected_at = now()`,
      [userId, vault.seal(key, owner(userId))],
    );
    return Response.json({ connected: true });
  }

  /** Email reminders: the key is kept only if a first email really leaves. */
  async function connectMail(request: Request, userId: string): Promise<Response> {
    const body = await request.json().catch(() => null);
    const key = typeof body?.key === "string" ? body.key.trim() : "";
    if (!/^re_[\w-]{8,200}$/.test(key)) return problem(422, "Le chiavi di Resend iniziano con re_. Controlla di averla copiata tutta.");
    const to = await emailOf(db, userId);
    if (!to) return problem(409, "Il tuo account non ha un indirizzo email.");
    try {
      await deps.mail(key, {
        to,
        subject: "I promemoria sono attivi",
        text: `Riceverai qui un'email due settimane prima, tre giorni prima e alla scadenza di una chiave.\n\n${deps.siteUrl}#/impostazioni\n`,
      });
    } catch (error) {
      console.error(error);
      if (error instanceof MailError && error.status === 403)
        return problem(422, `Resend non può scrivere a ${to}. L'account Resend deve avere questo stesso indirizzo.`);
      if (error instanceof MailError && error.status < 500 && error.status !== 429)
        return problem(422, "Resend non accetta questa chiave. Controlla di averla copiata tutta.");
      return problem(502, "Resend non risponde. Riprova tra qualche minuto.");
    }
    await db.query(
      `insert into connections (user_id, provider, secret) values ($1, 'resend', $2)
       on conflict (user_id, provider) do update set secret = excluded.secret, connected_at = now()`,
      [userId, vault.seal(key, mailOwner(userId))],
    );
    return Response.json({ connected: true });
  }

  async function route(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === "POST" && pathname === "/jobs/sync") {
      // Neon removes X-Neon-* headers sent by clients, so this one proves the call is the schedule's.
      if (!request.headers.get("x-neon-trigger-invocation-id")) return problem(401, "Not a scheduled call");
      const results = await syncEveryone();
      await sendReminders({ db, vault, mail: deps.mail, siteUrl: deps.siteUrl, now: deps.now }).catch(console.error);
      return Response.json(results);
    }

    const userId = await deps.verifyUser(request);
    if (!userId) return problem(401, "Sign in first");

    if (request.method === "POST" && pathname === "/sync") {
      const { rows } = await db.query("select secret from connections where user_id = $1 and provider = 'garmin'", [userId]);
      if (!rows.length) return problem(409, "Prima collega Garmin nelle impostazioni.");
      const key = vault.open(rows[0].secret, owner(userId));
      if (!key) return problem(409, "La chiave salvata non è più leggibile. Collega di nuovo Garmin nelle impostazioni.");
      return Response.json(await sync(userId, key, 45_000)); // someone is waiting in the browser
    }

    const provider = /^\/connections\/(garmin|resend)$/.exec(pathname)?.[1];
    if (provider) {
      if (request.method === "POST") return provider === "garmin" ? connectGarmin(request, userId) : connectMail(request, userId);
      if (request.method === "DELETE") {
        await db.query("delete from connections where user_id = $1 and provider = $2", [userId, provider]);
        return Response.json({ connected: false });
      }
    }

    const id = /^\/activities\/([^/]+)\/track$/.exec(pathname)?.[1];
    if (request.method === "GET" && id && UUID.test(id)) {
      const found = await db.query(
        "select 1 from activities where id = $1 and user_id = $2 and file_status = 'stored'",
        [id, userId],
      );
      const body = found.rows.length ? await deps.store.get(trackKey(userId, id)) : null;
      if (!body) return problem(404, "No track for this activity");
      return new Response(gunzipSync(body), {
        headers: { "content-type": "application/json", "cache-control": "private, max-age=3600" },
      });
    }
    return problem(404, "Not found");
  }

  return async function handle(request: Request): Promise<Response> {
    const origin = request.headers.get("origin");
    const cors: Record<string, string> = { vary: "Origin" };
    if (origin && deps.allowedOrigins.includes(origin)) {
      cors["access-control-allow-origin"] = origin;
      cors["access-control-allow-headers"] = "authorization, content-type";
      cors["access-control-allow-methods"] = "GET, POST, DELETE, OPTIONS";
    }
    let response: Response;
    try {
      response = request.method === "OPTIONS" ? new Response(null, { status: 204 }) : await route(request);
    } catch (error) {
      console.error(error);
      response = problem(500, "Something went wrong");
    }
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  };
}

const problem = (status: number, error: string) => Response.json({ error }, { status });
