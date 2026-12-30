import {
  NO_PROFILE, type Activity, type Api, type Connections, type DayKind, type Dish, type Food, type FoodTargets, type KeyDates, type Meal,
  type PlannedMeal, type Profile, type ShoppingMark, type Track, type Weight,
} from "./api.ts";
import { addDays, monday, today } from "./format.ts";

/** Invented data, so the site can be tried before any account exists. Nothing is saved. */
export function demoApi(): Api {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const now = today();
  let signedIn = true;
  let profile: Profile = { ...NO_PROFILE, display_name: "Prova", goal_kg: 95 };
  const connections: Connections = {};
  const keyDates: KeyDates = {};

  const names: [string, string, number, number][] = [
    ["Giro del lago", "gravel_cycling", 42, 520], ["Sterrati e argine", "gravel_cycling", 28, 140],
    ["Salita al passo", "gravel_cycling", 51, 1080], ["Forza a corpo libero", "strength_training", 0, 0],
    ["Scialpinismo, pendio facile", "backcountry_skiing", 7, 640], ["Camminata", "walking", 5, 60],
  ];
  const activities: Activity[] = [];
  for (let back = 1; back < 150; back += 1 + Math.round(random() * 3)) {
    const [name, sport, km, up] = names[Math.floor(random() * names.length)]!;
    const scale = 0.8 + random() * 0.5;
    const speed = sport === "gravel_cycling" ? 19 : sport === "walking" ? 5 : 2.6;
    const duration = km ? (km * scale * 3600) / speed : 1800;
    activities.push({
      id: `demo-${back}`, name, sport, start_local: `${addDays(now, -back)}T09:${10 + (back % 40)}:00`,
      duration_s: duration * 1.12, moving_s: duration, distance_m: km ? km * scale * 1000 : null,
      ascent_m: up ? up * scale : null, avg_speed_mps: km ? speed / 3.6 : null,
      avg_hr: 118 + random() * 26, max_hr: 160 + random() * 14, avg_power_w: null, calories: duration / 7,
      file_status: "stored", has_gps: km > 0, effort: back % 3 ? 4 : null, back_pain: back % 4 ? 2 : null, note: null,
    });
  }

  const weights: Weight[] = [];
  for (let back = 90; back >= 0; back -= 1 + Math.round(random() * 2)) {
    weights.push({ id: `w${back}`, day: addDays(now, -back), kg: Number((102 + back * 0.033 + (random() - 0.5) * 1.6).toFixed(1)), source: "garmin" });
  }

  const foods: Food[] = ([
    ["Mele", "Frutta e verdura", 52, 0.3, 180], ["Zucchine", "Frutta e verdura", 17, 1.2, null], ["Pane di segale", "Pane e cereali", 240, 8, null],
    ["Riso basmati", "Pane e cereali", 350, 8, null], ["Orata", "Carne e pesce", 120, 20, null], ["Uova", "Latticini e uova", 140, 12.5, 55],
    ["Kefir", "Latticini e uova", 55, 3.5, null], ["Fagioli in barattolo", "Dispensa", 95, 6.5, null], ["Olio d'oliva", "Dispensa", 900, 0, null],
  ] as [string, string, number, number, number | null][]).map(([name, aisle, kcal, protein_g, piece_g], i) =>
    ({ id: `f${i}`, name, aisle, kcal, protein_g, piece_g, favorite: i % 4 === 0 }));
  const dishes: Dish[] = ([
    ["Kefir, pane e mela", "colazione", [[6, 250], [2, 90], [0, 180]]], ["Uova e pane", "colazione", [[5, 110], [2, 100]]],
    ["Riso freddo ai fagioli", "pranzo", [[3, 90], [7, 150], [1, 150], [8, 10]]], ["Pranzo fuori", "pranzo", []],
    ["Orata e zucchine", "cena", [[4, 220], [1, 300], [2, 90], [8, 15]]], ["Frittata e insalata", "cena", [[5, 165], [1, 200], [2, 100], [8, 10]]],
    ["Una mela", "spuntino", [[0, 180]]],
  ] as [string, Meal, [number, number][]][]).map(([name, meal, parts], i) => ({
    id: `d${i}`, name, meal, ingredients: parts.map(([food, g]) => ({ food_id: `f${food}`, g })),
    kcal: parts.length ? null : 800, protein_g: parts.length ? null : 30, favorite: i % 3 === 0,
  }));
  let plan: PlannedMeal[] = Array.from({ length: 14 }, (_, i) => addDays(monday(now), i - 7)).flatMap((day, i) => i > 11 ? [] : [
    { day, meal: "colazione" as const, dish_id: `d${i % 2}` }, { day, meal: "pranzo" as const, dish_id: `d${2 + (i % 3 === 2 ? 1 : 0)}` },
    { day, meal: "cena" as const, dish_id: `d${4 + (i % 2)}` }, ...(i % 2 ? [] : [{ day, meal: "spuntino" as const, dish_id: "d6" }]),
  ]);
  const kinds: Record<string, DayKind> = { [addDays(monday(now), 5)]: "lunga" };
  let targets: FoodTargets = { kcal_rest: 2000, kcal_short: 2200, kcal_long: 2500, protein_g: 110 };
  const shopping = new Map<string, ShoppingMark[]>();
  const put = <T extends { id: string }>(rows: T[], row: Omit<T, "id">, id?: string) => {
    if (id) Object.assign(rows.find((r) => r.id === id)!, row);
    else rows.push({ ...row, id: crypto.randomUUID() } as T);
  };
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const drop = (day: string, meal: Meal) => (plan = plan.filter((m) => m.day !== day || m.meal !== meal));

  function track(id: string): Track {
    const activity = activities.find((a) => a.id === id)!;
    const n = 600;
    const km = (activity.distance_m ?? 0) / 1000;
    const column = (f: (x: number, i: number) => number) => Array.from({ length: n }, (_, i) => f(i / (n - 1), i));
    const none = column(() => 0).map(() => null);
    return {
      time_s: column((x) => Math.round(x * (activity.duration_s ?? 0))),
      distance_m: km ? column((x) => x * km * 1000) : none,
      altitude_m: km ? column((x) => 260 + (activity.ascent_m ?? 0) * (0.62 * Math.sin(Math.PI * x) ** 2 + 0.12 * Math.sin(9 * x) ** 2)) : none,
      speed_mps: km ? column((x) => (activity.avg_speed_mps ?? 0) * (1.05 - 0.5 * Math.cos(2 * Math.PI * x + 2.6) + 0.1 * Math.sin(60 * x))) : none,
      heart_rate: column((x) => (activity.avg_hr ?? 120) + 16 * Math.sin(3 * x) + 5 * Math.sin(41 * x) - 8),
      power_w: none,
      lat: km ? column((x) => 45.985 + km * 0.0016 * Math.sin(2 * Math.PI * x) + 0.004 * Math.sin(23 * x)) : none,
      lng: km ? column((x) => 9.257 + km * 0.0021 * (1 - Math.cos(2 * Math.PI * x)) + 0.004 * Math.cos(19 * x)) : none,
    };
  }

  return {
    demo: true,
    signedInAs: async () => (signedIn ? "prova@example.com" : null),
    signIn: async () => void (signedIn = true),
    signOut: async () => void (signedIn = false),
    activities: async () => activities,
    saveNotes: async (id, notes) => void Object.assign(activities.find((a) => a.id === id)!, notes),
    track: async (id) => track(id),
    weights: async () => [...weights].sort((a, b) => a.day.localeCompare(b.day)),
    async saveWeight(day, kg) {
      const same = weights.find((w) => w.day === day && w.source === "manual");
      if (same) same.kg = kg;
      else weights.push({ id: `m${day}`, day, kg, source: "manual" });
    },
    deleteWeight: async (id) => void weights.splice(weights.findIndex((w) => w.id === id), 1),
    days: async () => Array.from({ length: 14 }, (_, i) => ({
      day: addDays(now, -i), resting_hr: 58 + (i % 4), steps: 4000 + 700 * (i % 5), sleep_s: 25000 + 900 * (i % 4), sleep_score: 70 + (i % 9),
    })),
    profile: async () => profile,
    saveProfile: async (changes) => void (profile = { ...profile, ...changes }),
    connections: async () => ({ ...connections }),
    keyDates: async () => ({ ...keyDates }),
    saveKeyDate: async (provider, day) => void (day ? (keyDates[provider] = day) : delete keyDates[provider]),
    connectGarmin: async () => void (connections.garmin = new Date().toISOString()),
    disconnectGarmin: async () => void delete connections.garmin,
    connectMail: async () => void (connections.resend = new Date().toISOString()),
    disconnectMail: async () => void delete connections.resend,
    lastSync: async () => ({ started_at: new Date().toISOString(), finished_at: new Date().toISOString(), status: "ok", message: null, files_left: 0 }),
    foods: async () => [...foods].sort(byName),
    saveFood: async (food, id) => put(foods, food, id),
    deleteFood: async (id) => void foods.splice(foods.findIndex((f) => f.id === id), 1),
    dishes: async () => [...dishes].sort(byName),
    saveDish: async (dish, id) => put(dishes, dish, id),
    async deleteDish(id) {
      dishes.splice(dishes.findIndex((d) => d.id === id), 1);
      plan = plan.filter((m) => m.dish_id !== id);
    },
    plan: async (from, to) => plan.filter((m) => m.day >= from && m.day <= to),
    saveMeals: async (meals) => meals.forEach((m) => { drop(m.day, m.meal); plan.push(m); }),
    clearMeal: async (day, meal) => void drop(day, meal),
    dayKinds: async () => ({ ...kinds }),
    saveDayKind: async (day, kind) => void (kind ? (kinds[day] = kind) : delete kinds[day]),
    foodTargets: async () => targets,
    saveFoodTargets: async (changed) => void (targets = changed),
    shopping: async (week) => [...(shopping.get(week) ?? [])],
    saveShopping: async (week, mark) => void shopping.set(week, [...(shopping.get(week) ?? []).filter((m) => m.name !== mark.name), mark]),
    deleteShopping: async (week, name) => void shopping.set(week, (shopping.get(week) ?? []).filter((m) => m.name !== name)),
    syncNow: async () => ({ status: "ok", message: null, filesLeft: 0 }),
  };
}
