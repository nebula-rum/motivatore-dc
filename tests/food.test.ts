import assert from "node:assert/strict";
import { test } from "node:test";
import type { Recipe } from "../web/src/api.ts";
import { AISLES, aisle, amountText, foodKey, ingredient, ingredients, setRecipes, shoppingList } from "../web/src/food.ts";
import { IDEAS, SET_IDEAS } from "../web/src/ideas.ts";
import { ME, OTHER, as, database } from "./helpers.ts";

const recipe = (id: string, text: string, meal: Recipe["meal"] = "pranzo"): Recipe =>
  ({ id, name: id, meal, minutes: 5, portable: true, favorite: false, ingredients: text, steps: "", kcal: null, protein_g: null });

test("ingredient lines are read as a person writes them", () => {
  assert.deepEqual(ingredient("100 g pasta"), { name: "pasta", qty: 100, unit: "g" });
  assert.deepEqual(ingredient("1,5 kg di patate"), { name: "patate", qty: 1500, unit: "g" });
  assert.deepEqual(ingredient("200ml latte"), { name: "latte", qty: 200, unit: "ml" });
  assert.deepEqual(ingredient("2 gallette"), { name: "gallette", qty: 2, unit: "" });
  assert.deepEqual(ingredient(" sale "), { name: "sale", qty: null, unit: "" });
});
test("the shopping list adds portions and joins singular and plural", () => {
  const recipes = new Map([recipe("a", "1 uovo\n100 g pasta\nsale"), recipe("b", "3 uova\n35 g pasta")].map((r) => [r.id, r]));
  const list = shoppingList([{ recipe_id: "a", portions: 2 }, { recipe_id: "b", portions: 1 }, { recipe_id: "gone", portions: 9 }], recipes);
  assert.deepEqual(list.map((l) => [l.name, l.amount, l.aisle]), [["pasta", "240 g", "Pane e cereali"], ["sale", "", "Dispensa"], ["uova", "5", "Latticini e uova"]]);
  assert.deepEqual([amountText(1010, "g"), amountText(1500, "ml")], ["1,1 kg", "1,5 l"]);
});
test("every idea has quantities and a known aisle, and set ideas name real recipes", () => {
  for (const idea of IDEAS) for (const item of ingredients(idea.ingredients)) {
    assert.ok(item.qty, `${idea.name}: ${item.name}`);
    assert.ok(AISLES.includes(aisle(item.name)) && aisle(item.name) !== "Altro", item.name);
  }
  assert.equal(new Set(IDEAS.map((i) => foodKey(i.name))).size, IDEAS.length);
  for (const set of SET_IDEAS) for (const name of set.recipes) assert.ok(IDEAS.some((i) => i.name === name), name);
  assert.deepEqual(["tonno al naturale", "piselli surgelati", "mela", "petto di pollo"].map(aisle), ["Dispensa", "Surgelati", "Frutta e verdura", "Carne e pesce"]);
});
test("a set follows the day and skips deleted recipes", () => {
  assert.deepEqual(setRecipes({ recipe_ids: ["c", "gone", "a"] }, [recipe("c", "", "cena"), recipe("a", "", "colazione"), recipe("x", "")]).map((r) => r.id), ["a", "c"]);
});

test("food tables: own rows only", async () => {
  const db = await database();
  const ids: Record<string, string> = {};
  for (const user of [ME, OTHER]) {
    ids[user] = (await as(db, user, "insert into recipes (name, meal) values ('Riso', 'pranzo') returning id")).rows[0].id;
    await as(db, user, "insert into meal_sets (name, recipe_ids) values ('Ufficio', $1)", [[ids[user]]]);
    for (const portions of [1, 3])
      await as(db, user, `insert into planned_recipes (week, recipe_id, portions) values ('2026-12-28', $1, $2) on conflict (user_id, week, recipe_id)
        do update set week = excluded.week, recipe_id = excluded.recipe_id, portions = excluded.portions`, [ids[user], portions]);
    await as(db, user, "insert into shopping (week, name, done) values ('2026-12-28', 'ris', true)");
  }
  for (const table of ["recipes", "meal_sets", "planned_recipes", "shopping"]) {
    assert.deepEqual((await as(db, ME, `select user_id from ${table}`)).rows, [{ user_id: ME }], table);
    assert.equal((await as(db, "", `select * from ${table}`)).rows.length, 0, table);
    await assert.rejects(as(db, ME, `update ${table} set user_id = '${OTHER}'`), /permission denied/, table);
  }
  await assert.rejects(as(db, ME, "insert into planned_recipes (week, recipe_id, portions) values ('2027-01-04', $1, 1)", [ids[OTHER]]), /foreign key/);
  await as(db, ME, "delete from recipes");
  assert.deepEqual((await db.query("select user_id, portions from planned_recipes")).rows, [{ user_id: OTHER, portions: 3 }]);
});
