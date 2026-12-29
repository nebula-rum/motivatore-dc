import { createClient } from "@neon/neon-js/supabase";
import type { Activity, Api, DayMetrics, SyncRun, Weight } from "./api.ts";

const ACTIVITY =
  "id,name,sport,start_local,duration_s,moving_s,distance_m,ascent_m,avg_speed_mps,avg_hr,max_hr," +
  "avg_power_w,calories,file_status,has_gps,effort,back_pain,note";
const PAGE = 1000;

export function neonApi(urls: { auth: string; data: string; api: string }): Api {
  const client = createClient({ auth: { url: urls.auth }, dataApi: { url: urls.data } });

  function check<T>(result: { data: T; error: { message: string } | null }): T {
    if (result.error) throw new Error(result.error.message);
    return result.data;
  }

  /** Long histories come in pages, because the Data API limits each answer. */
  async function all<T>(page: (from: number, to: number) => PromiseLike<any>): Promise<T[]> {
    const rows: T[] = [];
    for (;;) {
      const next = check<T[]>(await page(rows.length, rows.length + PAGE - 1));
      rows.push(...next);
      if (next.length < PAGE) return rows;
    }
  }

  async function call(path: string, method = "GET"): Promise<any> {
    const { data } = await client.auth.getSession();
    const response = await fetch(urls.api.replace(/\/$/, "") + path, {
      method,
      headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` },
    }).catch(() => {
      throw new Error("Il collegamento con Garmin non risponde: forse non è ancora attivo.");
    });
    if (!response.ok) throw new Error(`Il server ha risposto ${response.status}`);
    return response.json();
  }

  return {
    demo: false,
    async signedInAs() {
      const { data } = await client.auth.getSession();
      return data.session?.user.email ?? null;
    },
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
    },
    async signUp(email, password) {
      check(await client.auth.signUp({ email, password, options: { data: { displayName: email.split("@")[0] } } }));
    },
    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw new Error(error.message);
    },
    activities: () =>
      all<Activity>((from, to) =>
        client.from("activities").select(ACTIVITY).order("start_time", { ascending: false }).order("id").range(from, to)),
    async saveNotes(id, notes) {
      check(await client.from("activities").update(notes).eq("id", id));
    },
    track: (id) => call(`/activities/${id}/track`),
    weights: () =>
      all<Weight>((from, to) =>
        client.from("weights").select("id,day,kg,source").order("day").order("source").range(from, to)),
    async saveWeight(day, kg) {
      check(await client.from("weights").upsert({ day, kg }, { onConflict: "user_id,day,source" }));
    },
    async deleteWeight(id) {
      check(await client.from("weights").delete().eq("id", id));
    },
    async days() {
      return check<DayMetrics[] | null>(
        await client.from("daily_metrics").select("day,resting_hr,steps,sleep_s,sleep_score")
          .order("day", { ascending: false }).limit(14)) ?? [];
    },
    async lastSync() {
      const runs = check<SyncRun[] | null>(
        await client.from("sync_runs").select("started_at,finished_at,status,message,files_left")
          .order("started_at", { ascending: false }).limit(1));
      return runs?.[0] ?? null;
    },
    syncNow: () => call("/sync", "POST"),
  };
}
