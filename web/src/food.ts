import type { Meal, MealSet, Planned, Recipe } from "./api.ts";
import { num } from "./format.ts";

export const MEALS: Record<Meal, string> = { colazione: "Colazione", pranzo: "Pranzo", cena: "Cena", spuntino: "Spuntino" };

export interface Ingredient { name: string; qty: number | null; unit: "g" | "ml" | "" }
/** One line as a person writes it: "100 g pasta", "2 uova", "sale". */
export function ingredient(line: string): Ingredient {
  const found = /^(\d+(?:[.,]\d+)?)\s*(?:(kg|g|ml|l)\s+)?(?:di\s+)?(.+)$/i.exec(line.trim());
  if (!found) return { name: line.trim(), qty: null, unit: "" };
  const unit = found[2]?.toLowerCase() ?? "";
  const many = unit === "kg" || unit === "l" ? 1000 : 1;
  return { name: found[3]!.trim(), qty: Number(found[1]!.replace(",", ".")) * many, unit: unit === "kg" ? "g" : unit === "l" ? "ml" : unit as "g" | "ml" | "" };
}
export const ingredients = (text: string) => text.split("\n").filter((line) => line.trim()).map(ingredient);

/** The same food in the singular and the plural: "uovo" and "uova", "banana" and "banane". */
export const foodKey = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim().replace(/[aeiou](?= |$)/g, "");

const AISLE_WORDS: [string, RegExp][] = [
  ["Surgelati", /surgelat/],
  ["Dispensa", /barattolo|scatola|tonno|passata|pelati|olio|aceto|sale\b|spezie|miele|marmellata|cioccolat|noci|mandorle|nocciole|semi\b|hummus|caff|burro di/],
  ["Carne e pesce", /pollo|tacchino|manzo|macinato|maiale|bresaola|prosciutto|merluzzo|salmone|orata|pesce|gamberi/],
  ["Latticini e uova", /uov|latte|yogurt|skyr|kefir|ricotta|mozzarella|feta|grana|parmigiano|formaggi/],
  ["Pane e cereali", /pane|piadin|pasta|riso|farro|couscous|avena|orzo|quinoa|cereali|gallette/],
  ["Frutta e verdura", /mel[ae]|banan|frutt|aranc|limon|per[ae]\b|pomodor|zucchin|insalata|rucola|spinaci|carot|patat|cipoll|aglio|verdur|broccol|peperon|finocch|cetriol|zucca|avocado/],
];
export const AISLES = ["Frutta e verdura", "Pane e cereali", "Carne e pesce", "Latticini e uova", "Dispensa", "Surgelati", "Altro"];
export const aisle = (name: string) => AISLE_WORDS.find(([, words]) => words.test(name.toLowerCase()))?.[0] ?? "Altro";

export interface ShoppingLine { key: string; name: string; aisle: string; amount: string }
/** Everything the planned dishes need, each food once. */
export function shoppingList(plan: Planned[], recipes: Map<string, Recipe>): ShoppingLine[] {
  const lines = new Map<string, { name: string; most: number; amounts: Map<string, number> }>();
  for (const { recipe_id, portions } of plan)
    for (const { name, qty, unit } of ingredients(recipes.get(recipe_id)?.ingredients ?? "")) {
      const key = foodKey(name), many = (qty ?? 0) * portions;
      const line = lines.get(key) ?? { name, most: 0, amounts: new Map() };
      if (many > line.most) Object.assign(line, { name, most: many });
      if (qty) line.amounts.set(unit, (line.amounts.get(unit) ?? 0) + many);
      lines.set(key, line);
    }
  return [...lines].map(([key, { name, amounts }]) =>
    ({ key, name, aisle: aisle(name), amount: [...amounts].map(([unit, qty]) => amountText(qty, unit)).join(" + ") }))
    .sort((a, b) => a.name.localeCompare(b.name, "it"));
}

/** Rounded up, so the shopping never falls short. */
export function amountText(qty: number, unit: string): string {
  if (!unit) return num(Math.ceil(qty - 0.01));
  const rounded = Math.ceil(qty / 10 - 0.01) * 10;
  return rounded < 1000 ? `${num(rounded)} ${unit}` : `${num(Math.ceil(rounded / 100) / 10, 1)} ${unit === "g" ? "kg" : "l"}`;
}

/** The recipes of a set that still exist, in the order of the day. */
export function setRecipes(set: Pick<MealSet, "recipe_ids">, recipes: Recipe[]): Recipe[] {
  const order = Object.keys(MEALS);
  return recipes.filter((r) => set.recipe_ids.includes(r.id)).sort((a, b) => order.indexOf(a.meal) - order.indexOf(b.meal));
}
