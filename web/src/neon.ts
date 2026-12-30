import { createClient } from "@neon/neon-js/supabase";
import {
  NO_PROFILE, type Activity, type Api, type DayMetrics, type MealSet, type Planned, type Profile, type Recipe, type ShoppingMark,
  type SyncRun, type Weight,
} from "./api.ts";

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

  async function call(path: string, method = "GET", body?: object): Promise<any> {
    const { data } = await client.auth.getSession();
    const response = await fetch(urls.api.replace(/\/$/, "") + path, {
      method,
      headers: {
        authorization: `Bearer ${data.session?.access_token ?? ""}`,
        ...(body && { "content-type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    }).catch(() => {
      throw new Error("Il servizio del sito non risponde. Riprova tra poco.");
    });
    if (!response.ok) {
      // These answers carry a message written for the person.
      const told = [409, 422, 502].includes(response.status) && (await response.json().catch(() => null))?.error;
      throw new Error(told || `Il server ha risposto ${response.status}`);
    }
    return response.json();
  }

  /** Adds a row, or changes the one with this id. */
  async function put(table: string, row: object, id?: string): Promise<string> {
    const rows = client.from(table);
    const [saved] = check<{ id: string }[] | null>(await (id ? rows.update(row).eq("id", id) : rows.insert(row)).select("id")) ?? [];
    if (!saved) throw new Error("questa voce non esiste più.");
    return saved.id;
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
    async profile() {
      const rows = check<Profile[] | null>(
        await client.from("profiles").select("display_name,birth_date,height_cm,goal_kg,avatar,arcgis_key").limit(1));
      return rows?.[0] ?? NO_PROFILE;
    },
    async saveProfile(changes) {
      check(await client.from("profiles").upsert(changes, { onConflict: "user_id" }));
    },
    async connections() {
      const rows = check<{ provider: string; connected_at: string }[] | null>(
        await client.from("connections").select("provider,connected_at"));
      return Object.fromEntries((rows ?? []).map((row) => [row.provider, row.connected_at]));
    },
    async keyDates() {
      const rows = check<{ provider: string; expires_on: string }[] | null>(
        await client.from("key_dates").select("provider,expires_on"));
      return Object.fromEntries((rows ?? []).map((row) => [row.provider, row.expires_on]));
    },
    async saveKeyDate(provider, day) {
      check(day
        ? await client.from("key_dates").upsert({ provider, expires_on: day }, { onConflict: "user_id,provider" })
        : await client.from("key_dates").delete().eq("provider", provider));
    },
    connectGarmin: (key) => call("/connections/garmin", "POST", { key }),
    disconnectGarmin: () => call("/connections/garmin", "DELETE"),
    connectMail: (key) => call("/connections/resend", "POST", { key }),
    disconnectMail: () => call("/connections/resend", "DELETE"),
    async lastSync() {
      const runs = check<SyncRun[] | null>(
        await client.from("sync_runs").select("started_at,finished_at,status,message,files_left")
          .order("started_at", { ascending: false }).limit(1));
      return runs?.[0] ?? null;
    },
    syncNow: () => call("/sync", "POST"),
    recipes: () => all<Recipe>((from, to) =>
      client.from("recipes").select("id,name,meal,minutes,portable,favorite,ingredients,steps,kcal,protein_g").order("name").order("id").range(from, to)),
    saveRecipe: (recipe, id) => put("recipes", recipe, id),
    async deleteRecipe(id) {
      check(await client.from("recipes").delete().eq("id", id));
    },
    mealSets: () => all<MealSet>((from, to) =>
      client.from("meal_sets").select("id,name,note,recipe_ids").order("name").order("id").range(from, to)),
    saveMealSet: (set, id) => put("meal_sets", set, id),
    async deleteMealSet(id) {
      check(await client.from("meal_sets").delete().eq("id", id));
    },
    async planned(week) {
      return check<Planned[] | null>(await client.from("planned_recipes").select("recipe_id,portions").eq("week", week)) ?? [];
    },
    async savePlanned(week, dishes) {
      const keep = dishes.filter((d) => d.portions > 0), out = dishes.filter((d) => d.portions <= 0);
      if (keep.length)
        check(await client.from("planned_recipes").upsert(keep.map((d) => ({ week, ...d })), { onConflict: "user_id,week,recipe_id" }));
      if (out.length)
        check(await client.from("planned_recipes").delete().eq("week", week).in("recipe_id", out.map((d) => d.recipe_id)));
    },
    async shopping(week) {
      return check<ShoppingMark[] | null>(await client.from("shopping").select("name,done,manual").eq("week", week).order("name")) ?? [];
    },
    async saveShopping(week, mark) {
      check(await client.from("shopping").upsert({ week, ...mark }, { onConflict: "user_id,week,name" }));
    },
    async deleteShopping(week, name) {
      check(await client.from("shopping").delete().eq("week", week).eq("name", name));
    },
  };
}
