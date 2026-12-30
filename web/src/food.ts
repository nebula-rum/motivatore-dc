import type { Activity, DayKind, Dish, Food, FoodTargets, Meal, PlannedMeal } from "./api.ts";
import { num } from "./format.ts";

export const MEALS: Record<Meal, string> = { colazione: "Colazione", pranzo: "Pranzo", cena: "Cena", spuntino: "Spuntino" };
export const KINDS: Record<DayKind, string> = { riposo: "Riposo", breve: "Casa o uscita breve", lunga: "Uscita lunga" };
/** In the order of a walk through the shop. */
export const AISLES = ["Frutta e verdura", "Pane e cereali", "Carne e pesce", "Latticini e uova", "Dispensa", "Surgelati", "Altro"] as const;
const LONG_S = 90 * 60;

export interface Amount { kcal: number; protein: number }
export const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));

/** From the ingredients when there are any, otherwise the estimate typed for the whole dish. */
export function dishAmount(dish: Dish, foods: Map<string, Food>): Amount {
  if (!dish.ingredients.length) return { kcal: dish.kcal ?? 0, protein: dish.protein_g ?? 0 };
  const total = { kcal: 0, protein: 0 };
  for (const { food_id, g } of dish.ingredients) {
    const food = foods.get(food_id);
    total.kcal += ((food?.kcal ?? 0) * g) / 100;
    total.protein += ((food?.protein_g ?? 0) * g) / 100;
  }
  return total;
}

export function dayAmount(meals: PlannedMeal[], dishes: Map<string, Dish>, foods: Map<string, Food>): Amount {
  return meals.map((m) => dishes.get(m.dish_id)).reduce((total, dish) => {
    const one = dish ? dishAmount(dish, foods) : { kcal: 0, protein: 0 };
    return { kcal: total.kcal + one.kcal, protein: total.protein + one.protein };
  }, { kcal: 0, protein: 0 });
}

/** What the person chose, otherwise what Garmin recorded that day. */
export function dayKind(day: string, chosen: DayKind | undefined, activities: Pick<Activity, "start_local" | "duration_s">[]): DayKind {
  if (chosen) return chosen;
  const longest = Math.max(0, ...activities.filter((a) => a.start_local.startsWith(day)).map((a) => a.duration_s ?? 0));
  return longest > LONG_S ? "lunga" : longest ? "breve" : "riposo";
}

export const kcalTarget = (targets: FoodTargets, kind: DayKind) =>
  ({ riposo: targets.kcal_rest, breve: targets.kcal_short, lunga: targets.kcal_long })[kind];

export interface ShoppingLine { name: string; aisle: string; amount: string }
export function shoppingList(plan: PlannedMeal[], dishes: Map<string, Dish>, foods: Map<string, Food>): ShoppingLine[] {
  const grams = new Map<string, number>();
  for (const meal of plan)
    for (const { food_id, g } of dishes.get(meal.dish_id)?.ingredients ?? []) grams.set(food_id, (grams.get(food_id) ?? 0) + g);
  return [...grams].flatMap(([id, g]) => {
    const food = foods.get(id);
    return food ? [{ name: food.name, aisle: food.aisle, amount: amountText(g, food.piece_g) }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, "it"));
}

/** Rounded up, so the week never runs short. */
export function amountText(g: number, piece: number | null): string {
  if (piece) return `${num(Math.ceil(g / piece - 0.01))} pz`;
  const rounded = Math.ceil(g / 10 - 0.01) * 10;
  return rounded < 1000 ? `${num(rounded)} g` : `${num(Math.ceil(rounded / 100) / 10, 1)} kg`;
}
