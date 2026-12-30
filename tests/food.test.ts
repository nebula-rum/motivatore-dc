import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dish, Food, PlannedMeal } from "../web/src/api.ts";
import { amountText, byId, dayAmount, dayKind, dishAmount, kcalTarget, shoppingList } from "../web/src/food.ts";
import { ME, OTHER, as, database } from "./helpers.ts";

const food = (id: string, kcal: number, protein_g: number, piece_g: number | null = null): Food => ({ id, name: id, aisle: "Dispensa", kcal, protein_g, piece_g, favorite: false });
const dish = (id: string, ingredients: Dish["ingredients"], kcal: number | null = null, protein_g: number | null = null): Dish => ({ id, name: id, meal: "pranzo", ingredients, kcal, protein_g, favorite: false });
const foods = byId([food("riso", 350, 8), food("uova", 140, 12, 55)]);
const dishes = byId([dish("a", [{ food_id: "riso", g: 100 }, { food_id: "uova", g: 110 }]), dish("fuori", [], 800, 30)]);
const plan: PlannedMeal[] = [
  { day: "2026-12-28", meal: "pranzo", dish_id: "a" }, { day: "2026-12-28", meal: "cena", dish_id: "fuori" }, { day: "2026-12-28", meal: "colazione", dish_id: "gone" }];

test("calories come from the ingredients, or from the estimate without them", () => {
  assert.equal(Math.round(dishAmount(dishes.get("a")!, foods).kcal), 504);
  assert.deepEqual(dishAmount(dishes.get("fuori")!, foods), { kcal: 800, protein: 30 });
  assert.equal(Math.round(dayAmount(plan, dishes, foods).kcal), 1304);
});
test("the kind of day follows Garmin until the person chooses", () => {
  const ride = (minutes: number) => [{ start_local: "2026-12-28T09:00:00", duration_s: minutes * 60 }];
  assert.deepEqual([dayKind("2026-12-28", undefined, ride(120)), dayKind("2026-12-28", undefined, ride(90)), dayKind("2026-12-29", undefined, ride(120)), dayKind("2026-12-28", "riposo", ride(120))],
    ["lunga", "breve", "riposo", "riposo"]);
  assert.equal(kcalTarget({ kcal_rest: 1, kcal_short: 2, kcal_long: 3, protein_g: null }, "lunga"), 3);
});
test("the shopping list adds up the week, in pieces or rounded up", () => {
  const list = shoppingList([...plan, { day: "2026-12-29", meal: "pranzo", dish_id: "a" }], dishes, foods);
  assert.deepEqual(list.map((l) => [l.name, l.amount]), [["riso", "200 g"], ["uova", "4 pz"]]);
  assert.deepEqual([amountText(111, null), amountText(1010, null), amountText(56, 55)], ["120 g", "1,1 kg", "2 pz"]);
});

test("food tables: own rows only", async () => {
  const db = await database();
  const ids: Record<string, string> = {};
  for (const user of [ME, OTHER]) {
    await as(db, user, "insert into foods (name, aisle, kcal, protein_g) values ('Riso', 'Dispensa', 350, 8)");
    ids[user] = (await as(db, user, "insert into dishes (name, meal, ingredients) values ('Riso', 'pranzo', '[]') returning id")).rows[0].id;
    for (let twice = 0; twice < 2; twice++)
      await as(db, user, `insert into meal_plan (day, meal, dish_id) values ('2026-12-28', 'pranzo', $1)
        on conflict (user_id, day, meal) do update set day = excluded.day, meal = excluded.meal, dish_id = excluded.dish_id`, [ids[user]]);
    await as(db, user, "insert into food_days (day, kind) values ('2026-12-28', 'lunga')");
    await as(db, user, "insert into food_targets (kcal_rest) values (2000)");
    await as(db, user, "insert into shopping (week, name, done) values ('2026-12-28', 'Riso', true)");
  }
  for (const table of ["foods", "dishes", "meal_plan", "food_days", "food_targets", "shopping"]) {
    assert.deepEqual((await as(db, ME, `select user_id from ${table}`)).rows, [{ user_id: ME }], table);
    assert.equal((await as(db, "", `select * from ${table}`)).rows.length, 0, table);
    await assert.rejects(as(db, ME, `update ${table} set user_id = '${OTHER}'`), /permission denied/, table);
  }
  await assert.rejects(as(db, ME, "insert into meal_plan (day, meal, dish_id) values ('2026-12-29', 'cena', $1)", [ids[OTHER]]), /foreign key/);
  await as(db, ME, "delete from dishes");
  assert.deepEqual((await db.query("select user_id from meal_plan")).rows, [{ user_id: OTHER }]);
});
