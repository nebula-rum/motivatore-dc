import { unzipSync } from "fflate";

const BASE_URL = "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const MAX_RETRIES = 2;

export class GarminError extends Error {
  readonly status: number;
  constructor(status: number, path: string) {
    super(`Garmin ha risposto ${status} per ${path}`);
    this.status = status;
  }
}

export interface Garmin {
  /** Throws a GarminError when Garmin refuses the key. */
  check(): Promise<void>;
  json(path: string, query?: Record<string, string | number>): Promise<unknown>;
  /** The original FIT file of an activity, or null when Garmin has none. */
  fitFile(activityId: string): Promise<Uint8Array | null>;
}

/** Read-only client for Garmin's Personal API. */
export function createGarmin(apiKey: string, fetchImpl: typeof fetch = fetch, pauseMs = 1000): Garmin {
  let token: string | undefined;

  async function newToken(): Promise<string> {
    const response = await fetchImpl(BASE_URL + TOKEN_PATH, {
      method: "POST",
      headers: { Authorization: `ApiKey ${apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new GarminError(response.status, "la chiave personale");
    return (await response.text()).trim();
  }

  async function get(path: string, accept: string): Promise<Response> {
    token ??= await newToken();
    let renewed = false;
    for (let attempt = 0; ; ) {
      const response = await fetchImpl(BASE_URL + path, {
        headers: { Accept: accept, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return response;
      if (response.status === 401 && !renewed) {
        token = await newToken();
        renewed = true;
        continue;
      }
      if ([429, 502, 503, 504].includes(response.status) && attempt < MAX_RETRIES) {
        const asked = Number(response.headers.get("retry-after"));
        await sleep(asked > 0 ? Math.min(asked, 30) * 1000 : pauseMs * 2 ** attempt);
        attempt++;
        continue;
      }
      throw new GarminError(response.status, path.split("?")[0]!);
    }
  }

  return {
    async check() {
      token = await newToken();
    },
    async json(path, query = {}) {
      const params = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
      const response = await get(params.size ? `${path}?${params}` : path, "application/json");
      const text = await response.text(); // 204 and empty bodies mean "no data"
      return text.trim() ? JSON.parse(text) : null;
    },
    async fitFile(activityId) {
      if (!/^\d+$/.test(activityId)) throw new Error("Unexpected activity id");
      let response: Response;
      try {
        response = await get(`/download-service/files/activity/${activityId}`, "*/*");
      } catch (error) {
        if (error instanceof GarminError && error.status === 404) return null;
        throw error;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) return null;
      const files = unzipSync(bytes, { filter: (file) => file.name.toLowerCase().endsWith(".fit") });
      return Object.values(files)[0] ?? null;
    },
  };
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
