import { gunzipSync } from "node:zlib";
import { runSync, trackKey, type Db, type Store } from "./sync.ts";
import type { Garmin } from "./garmin.ts";

export interface Deps {
  db: Db;
  store: Store;
  garmin: () => Garmin;
  /** The signed-in user's id, or null when the token is missing or invalid. */
  verifyUser: (request: Request) => Promise<string | null>;
  syncUserId: string;
  allowedOrigins: string[];
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function createHandler(deps: Deps) {
  const sync = (budgetMs: number) =>
    runSync({ db: deps.db, store: deps.store, garmin: deps.garmin(), userId: deps.syncUserId, budgetMs });

  async function route(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (request.method === "POST" && pathname === "/jobs/sync") {
      // Neon removes X-Neon-* headers sent by clients, so this one proves the call is the schedule's.
      if (!request.headers.get("x-neon-trigger-invocation-id")) return problem(401, "Not a scheduled call");
      return Response.json(await sync(240_000));
    }

    const userId = await deps.verifyUser(request);
    if (!userId) return problem(401, "Sign in first");

    if (request.method === "POST" && pathname === "/sync") {
      if (userId !== deps.syncUserId) return problem(403, "No Garmin account is linked to this user");
      return Response.json(await sync(45_000)); // someone is waiting in the browser
    }

    const id = /^\/activities\/([^/]+)\/track$/.exec(pathname)?.[1];
    if (request.method === "GET" && id && UUID.test(id)) {
      const found = await deps.db.query(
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
      cors["access-control-allow-methods"] = "GET, POST, OPTIONS";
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
