import type { Api, DayKind, Dish, Food, FoodTargets, Meal, PlannedMeal } from "./api.ts";
import { message } from "./errors.ts";
import { AISLES, KINDS, MEALS, byId, dayAmount, dayKind, dishAmount, kcalTarget, shoppingList } from "./food.ts";
import { addDays, date, esc, monday, num, shortDate, today } from "./format.ts";

interface Page { api: Api; render: () => Promise<void> }
type Show = (main: HTMLElement) => void;

const TABS: [string, string][] = [["", "Settimana"], ["spesa", "Spesa"], ["piatti", "Piatti e cibi"]];
const MEAL_NAMES = Object.keys(MEALS) as Meal[];
let week = ""; // shared by the plan and the shopping list

export async function foodPage(page: Page, tab = ""): Promise<Show> {
  week ||= monday(today());
  const show = tab === "spesa" ? await shoppingPage(page) : tab === "piatti" ? await dishesPage(page) : await weekPage(page);
  return (main) => {
    main.innerHTML = `<section class="page food"><h1>Cibo</h1>
      <div class="tabs">${TABS.map(([path, label]) =>
        `<a href="#/cibo${path && `/${path}`}"${path === tab ? ` aria-current="page"` : ""}>${label}</a>`).join("")}</div>
      <p class="error" id="food-error" role="alert"></p><div id="food"></div></section>`;
    show(main.querySelector<HTMLElement>("#food")!);
  };
}

/** Runs a change and says on the page if it was not saved. */
async function attempt(action: () => Promise<unknown>): Promise<boolean> {
  const box = document.querySelector("#food-error");
  if (box) box.textContent = "";
  try {
    await action();
    return true;
  } catch (error) {
    const text = message(error);
    if (box) {
      box.textContent = `Non salvato: ${/duplicate key/.test(text) ? "questo nome c'è già." : text}`;
      box.scrollIntoView({ block: "center" });
    }
    return false;
  }
}

const weekBar = () => `<div class="week"><button class="plain" data-week="-7">Precedente</button>
  <h2>${shortDate(week)} – ${shortDate(addDays(week, 6))}</h2><button class="plain" data-week="7">Successiva</button></div>`;
function weekButtons(host: HTMLElement, render: () => Promise<void>) {
  host.querySelectorAll<HTMLElement>("[data-week]").forEach((b) => b.addEventListener("click", () => {
    week = addDays(week, Number(b.dataset.week));
    render();
  }));
}

/** Favourites first, each group in alphabetical order as it came. */
const favouritesFirst = <T extends { favorite: boolean }>(rows: T[]) => [...rows.filter((r) => r.favorite), ...rows.filter((r) => !r.favorite)];
const option = (value: string, label: string, selected: boolean) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`;

async function weekPage({ api, render }: Page): Promise<Show> {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const [foodRows, dishRows, plan, kinds, saved, activities] = await Promise.all(
    [api.foods(), api.dishes(), api.plan(week, days[6]!), api.dayKinds(week, days[6]!), api.foodTargets(), api.activities()]);
  const foods = byId(foodRows), dishes = byId(dishRows);
  let targets = saved;
  return (host) => {
    const chosen = (day: string, meal: Meal) => plan.find((m) => m.day === day && m.meal === meal)?.dish_id ?? "";
    host.innerHTML = `${weekBar()}
      ${dishRows.length ? "" : `<p>Per comporre la settimana servono i tuoi piatti. <a href="#/cibo/piatti">Aggiungi il primo</a></p>`}
      <div class="days">${days.map((day) => `<fieldset class="day${day === today() ? " now" : ""}" data-day="${day}">
        <legend>${date(day, { weekday: "long", day: "numeric", month: "short" })}</legend>
        <label>Giornata<select data-kind></select></label>
        ${MEAL_NAMES.map((meal) => `<label>${MEALS[meal]}<select data-meal="${meal}">${option("", "–", false)}
          ${favouritesFirst(dishRows.filter((d) => d.meal === meal)).map((d) => option(d.id, `${d.favorite ? "★ " : ""}${d.name}`, d.id === chosen(day, meal))).join("")}</select></label>`).join("")}
        <p class="total" role="status"></p></fieldset>`).join("")}</div>
      <p><button class="primary" id="copy">Copia dalla settimana prima</button></p>
      <p class="sub">La copia riempie solo i pasti ancora vuoti.</p>
      <form id="targets"><h2>Obiettivi al giorno</h2>
        ${([["kcal_rest", "Riposo, kcal"], ["kcal_short", "Casa o uscita breve, kcal"], ["kcal_long", "Uscita lunga (oltre 90 minuti), kcal"], ["protein_g", "Proteine, g"]] as [keyof FoodTargets, string][])
          .map(([key, label]) => `<label>${label}<input name="${key}" type="number" inputmode="numeric" min="${key === "protein_g" ? 20 : 1200}" max="${key === "protein_g" ? 400 : 6000}" value="${targets[key] ?? ""}"></label>`).join("")}
        <button class="primary">Salva</button> <span role="status"></span></form>`;
    weekButtons(host, render);

    const drawDay = (box: HTMLElement) => {
      const day = box.dataset.day!;
      const kind = dayKind(day, kinds[day], activities);
      box.querySelector("[data-kind]")!.innerHTML = option("", `Automatica: ${KINDS[dayKind(day, undefined, activities)].toLowerCase()}`, !kinds[day])
        + (Object.keys(KINDS) as DayKind[]).map((k) => option(k, KINDS[k], kinds[day] === k)).join("");
      const { kcal, protein } = dayAmount(plan.filter((m) => m.day === day), dishes, foods);
      const target = kcalTarget(targets, kind);
      const left = target ? Math.round(target - kcal) : 0;
      box.querySelector(".total")!.innerHTML = `<b>${num(kcal)}</b>${target ? ` di ${num(target)}` : ""} kcal, <b>${num(protein)}</b>${targets.protein_g ? ` di ${num(targets.protein_g)}` : ""} g di proteine
        ${target && kcal ? `<small>${left > 0 ? `Restano ${num(left)} kcal` : left < 0 ? `${num(-left)} kcal oltre l'obiettivo` : "Obiettivo raggiunto"}</small>` : ""}`;
    };
    const boxes = [...host.querySelectorAll<HTMLElement>("[data-day]")];
    boxes.forEach((box) => {
      const day = box.dataset.day!;
      drawDay(box);
      box.querySelector<HTMLSelectElement>("[data-kind]")!.addEventListener("change", async (event) => {
        const kind = ((event.target as HTMLSelectElement).value || null) as DayKind | null;
        if (await attempt(() => api.saveDayKind(day, kind))) {
          if (kind) kinds[day] = kind;
          else delete kinds[day];
        }
        drawDay(box);
      });
      box.querySelectorAll<HTMLSelectElement>("[data-meal]").forEach((select) => select.addEventListener("change", async () => {
        const meal = select.dataset.meal as Meal, dish_id = select.value;
        if (!(await attempt(() => dish_id ? api.saveMeals([{ day, meal, dish_id }]) : api.clearMeal(day, meal)))) {
          select.value = chosen(day, meal);
          return;
        }
        const at = plan.findIndex((m) => m.day === day && m.meal === meal);
        if (at >= 0) plan.splice(at, 1);
        if (dish_id) plan.push({ day, meal, dish_id });
        drawDay(box);
      }));
    });
    host.querySelector("#copy")!.addEventListener("click", async () => {
      let copied: PlannedMeal[] = [];
      const done = await attempt(async () => {
        copied = (await api.plan(addDays(week, -7), addDays(week, -1)))
          .map((m) => ({ day: addDays(m.day, 7), meal: m.meal, dish_id: m.dish_id })).filter((m) => !chosen(m.day, m.meal));
        if (!copied.length) throw new Error("non c'è niente da copiare dalla settimana prima.");
        await api.saveMeals(copied);
      });
      if (done) await render();
    });
    const form = host.querySelector<HTMLFormElement>("#targets")!;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = new FormData(form);
      const next = Object.fromEntries((Object.keys(targets) as (keyof FoodTargets)[]).map((key) => [key, Number(values.get(key)) || null])) as unknown as FoodTargets;
      const status = form.querySelector("[role=status]")!;
      status.textContent = "";
      if (!(await attempt(() => api.saveFoodTargets(next)))) return;
      targets = next;
      boxes.forEach(drawDay);
      status.textContent = "Salvato";
    });
  };
}

async function shoppingPage({ api, render }: Page): Promise<Show> {
  const [foods, dishes, plan, marks] = await Promise.all([api.foods(), api.dishes(), api.plan(week, addDays(week, 6)), api.shopping(week)]);
  const here = week;
  return (host) => {
    const planned = shoppingList(plan, byId(dishes), byId(foods));
    const done = new Set(marks.filter((m) => m.done).map((m) => m.name));
    const lines = [...planned.map((line) => ({ ...line, manual: false })),
      ...marks.filter((m) => m.manual && !planned.some((line) => line.name === m.name)).map((m) => ({ name: m.name, aisle: "Aggiunti a mano", amount: "", manual: true }))];
    const aisles = [...new Set([...AISLES.filter((a) => a !== "Altro"), ...lines.map((l) => l.aisle).filter((a) => a !== "Aggiunti a mano"), "Aggiunti a mano"])];
    host.innerHTML = `${weekBar()}
      ${lines.length ? `<p class="sub" id="left" role="status"></p>` : `<p>La lista si riempie da sola con i pasti della settimana. <a href="#/cibo">Scegli i pasti</a></p>`}
      <div class="shopping">${aisles.map((aisle) => {
        const some = lines.filter((l) => l.aisle === aisle);
        return some.length ? `<section><h2>${esc(aisle)}</h2><ul>${some.map((l) => `<li><label><input type="checkbox" value="${esc(l.name)}"${l.manual ? " data-manual" : ""}${done.has(l.name) ? " checked" : ""}>
          <span>${esc(l.name)}</span><b>${l.amount}</b></label>${l.manual ? `<button class="plain" data-remove="${esc(l.name)}" aria-label="Togli ${esc(l.name)}">Togli</button>` : ""}</li>`).join("")}</ul></section>` : "";
      }).join("")}</div>
      <form id="extra"><label>Aggiungi alla lista<input name="name" maxlength="80" required autocomplete="off"></label><button class="primary">Aggiungi</button></form>`;
    weekButtons(host, render);
    const boxes = [...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    const count = () => {
      const left = boxes.filter((b) => !b.checked).length;
      const line = host.querySelector("#left");
      if (line) line.textContent = left ? `${left === 1 ? "Manca" : "Mancano"} ${left} ${left === 1 ? "prodotto" : "prodotti"} su ${boxes.length}. I pesi sono a crudo.` : "Hai preso tutto.";
    };
    count();
    boxes.forEach((box) => box.addEventListener("change", async () => {
      const mark = { name: box.value, done: box.checked, manual: "manual" in box.dataset };
      if (!(await attempt(() => api.saveShopping(here, mark)))) box.checked = !box.checked;
      count();
    }));
    host.querySelectorAll<HTMLElement>("[data-remove]").forEach((b) => b.addEventListener("click", async () => {
      if (await attempt(() => api.deleteShopping(here, b.dataset.remove!))) await render();
    }));
    host.querySelector<HTMLFormElement>("#extra")!.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = String(new FormData(event.target as HTMLFormElement).get("name")).trim();
      if (name && (await attempt(() => api.saveShopping(here, { name, done: false, manual: true })))) await render();
    });
  };
}

const decimal = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "").trim().replace(",", ".");
  return text ? Number(text) : null;
};

async function dishesPage({ api, render }: Page): Promise<Show> {
  const [foods, dishes] = await Promise.all([api.foods(), api.dishes()]);
  const known = byId(foods);
  return (host) => {
    const star = (kind: string, row: { id: string; name: string; favorite: boolean }) =>
      `<button class="star" data-star="${kind}" data-id="${row.id}" aria-pressed="${row.favorite}" aria-label="Preferito: ${esc(row.name)}">${row.favorite ? "★" : "☆"}</button>`;
    host.innerHTML = `<div class="columns inner"><div><h2>Piatti</h2>
      ${dishes.length ? MEAL_NAMES.map((meal) => {
        const some = favouritesFirst(dishes.filter((d) => d.meal === meal));
        return some.length ? `<table class="list"><thead><tr><th>${MEALS[meal]}</th><th>kcal</th><th>Proteine</th><th></th></tr></thead><tbody>${some.map((d) => {
          const { kcal, protein } = dishAmount(d, known);
          return `<tr><td>${star("dish", d)} ${esc(d.name)}</td><td>${num(kcal)}</td><td>${num(protein)} g</td><td><button class="plain" data-edit="dish" data-id="${d.id}" aria-label="Modifica ${esc(d.name)}">Modifica</button></td></tr>`;
        }).join("")}</tbody></table>` : "";
      }).join("") : `<p class="sub">Ancora nessun piatto.</p>`}
      </div><div id="dish-form"></div></div>
      <div class="columns inner"><div><h2>Cibi</h2>
      ${foods.length ? `<table class="list"><thead><tr><th>Valori per 100 g</th><th>kcal</th><th>Proteine</th><th></th></tr></thead><tbody>${favouritesFirst(foods).map((f) => `<tr>
        <td>${star("food", f)} ${esc(f.name)}</td><td>${num(f.kcal)}</td><td>${num(f.protein_g, 1)} g</td><td><button class="plain" data-edit="food" data-id="${f.id}" aria-label="Modifica ${esc(f.name)}">Modifica</button></td></tr>`).join("")}</tbody></table>` : `<p class="sub">Aggiungi i cibi che compri, poi usali nei piatti.</p>`}
      </div><div id="food-form"></div></div>`;

    host.querySelectorAll<HTMLElement>("[data-star]").forEach((b) => b.addEventListener("click", async () => {
      const flip = <T extends { id: string; favorite: boolean }>({ id: _, ...rest }: T) => ({ ...rest, favorite: !rest.favorite });
      const id = b.dataset.id!;
      if (await attempt(() => b.dataset.star === "dish"
        ? api.saveDish(flip(dishes.find((d) => d.id === id)!), id) : api.saveFood(flip(known.get(id)!), id))) await render();
    }));
    host.querySelectorAll<HTMLElement>("[data-edit]").forEach((b) => b.addEventListener("click", () => {
      const form = b.dataset.edit === "dish" ? dishForm(dishes.find((d) => d.id === b.dataset.id)) : foodForm(known.get(b.dataset.id!));
      form.scrollIntoView({ block: "center" });
      form.querySelector("input")!.focus({ preventScroll: true });
    }));
    /** The second press deletes, so one slip does not. */
    const deleting = (form: HTMLFormElement, action: () => Promise<void>) => form.querySelector<HTMLButtonElement>("[data-delete]")?.addEventListener("click", async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      if (!button.dataset.sure) {
        button.dataset.sure = "1";
        button.textContent = "Conferma: elimina";
      } else if (await attempt(action)) await render();
    });
    const buttons = (editing: boolean) => `<button class="primary">Salva</button>${editing ? ` <button type="button" class="plain" data-delete>Elimina</button> <button type="button" class="plain" data-new>Annulla</button>` : ""}`;

    function foodForm(food?: Food): HTMLFormElement {
      const box = host.querySelector("#food-form")!;
      box.innerHTML = `<form><h2>${food ? "Modifica cibo" : "Nuovo cibo"}</h2>
        <label>Nome<input name="name" required maxlength="80" autocomplete="off" value="${esc(food?.name)}"></label>
        <label>Reparto<select name="aisle">${AISLES.map((a) => option(a, a, a === (food?.aisle ?? "Altro"))).join("")}</select></label>
        <label>kcal per 100 g<input name="kcal" required inputmode="decimal" value="${food ? num(food.kcal, food.kcal % 1 ? 1 : 0) : ""}"></label>
        <label>Proteine per 100 g<input name="protein" required inputmode="decimal" value="${food ? num(food.protein_g, food.protein_g % 1 ? 1 : 0) : ""}"></label>
        <label>Peso di un pezzo in g, se lo compri a pezzi<input name="piece" inputmode="decimal" value="${food?.piece_g ?? ""}"></label>
        ${buttons(Boolean(food))}</form>`;
      const form = box.querySelector("form")!;
      form.querySelector("[data-new]")?.addEventListener("click", () => foodForm());
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const v = new FormData(form);
        const kcal = decimal(v.get("kcal")), protein_g = decimal(v.get("protein")), piece_g = decimal(v.get("piece"));
        if (await attempt(async () => {
          if (kcal === null || !(kcal >= 0 && kcal <= 900)) throw new Error("scrivi le kcal per 100 g, tra 0 e 900.");
          if (protein_g === null || !(protein_g >= 0 && protein_g <= 100)) throw new Error("scrivi le proteine per 100 g, tra 0 e 100.");
          if (piece_g !== null && !(piece_g > 0 && piece_g < 10000)) throw new Error("il peso di un pezzo va in grammi.");
          await api.saveFood({ name: String(v.get("name")).trim(), aisle: String(v.get("aisle")), kcal, protein_g, piece_g, favorite: food?.favorite ?? false }, food?.id);
        })) await render();
      });
      if (food) deleting(form, async () => {
        const used = dishes.filter((d) => d.ingredients.some((i) => i.food_id === food.id));
        if (used.length) throw new Error(`${food.name} è in questi piatti: ${used.map((d) => d.name).join(", ")}. Toglilo prima da lì.`);
        await api.deleteFood(food.id);
      });
      return form;
    }

    function dishForm(dish?: Dish): HTMLFormElement {
      const box = host.querySelector("#dish-form")!;
      const row = (food_id = "", g: number | string = "") => `<div class="part"><select name="food" aria-label="Ingrediente">${option("", "Scegli un cibo", !food_id)}
        ${favouritesFirst(foods).map((f) => option(f.id, f.name, f.id === food_id)).join("")}</select><input name="g" inputmode="decimal" aria-label="Grammi" placeholder="g" value="${g}"></div>`;
      box.innerHTML = `<form><h2>${dish ? "Modifica piatto" : "Nuovo piatto"}</h2>
        <label>Nome<input name="name" required maxlength="80" autocomplete="off" value="${esc(dish?.name)}"></label>
        <label>Pasto<select name="meal">${MEAL_NAMES.map((m) => option(m, MEALS[m], m === dish?.meal)).join("")}</select></label>
        <p class="parts-title">Ingredienti, in grammi a crudo</p><div class="parts">${(dish?.ingredients ?? []).map((i) => row(i.food_id, i.g)).join("")}${row()}</div>
        <button type="button" class="plain" data-more>Altro ingrediente</button>
        <details${dish && !dish.ingredients.length ? " open" : ""}><summary>Senza ingredienti, per esempio un pranzo fuori</summary>
          <label>kcal stimate<input name="kcal" inputmode="decimal" value="${dish?.kcal ?? ""}"></label>
          <label>Proteine stimate in g<input name="protein" inputmode="decimal" value="${dish?.protein_g ?? ""}"></label></details>
        ${buttons(Boolean(dish))}</form>`;
      const form = box.querySelector("form")!;
      form.querySelector("[data-more]")!.addEventListener("click", () => form.querySelector(".parts")!.insertAdjacentHTML("beforeend", row()));
      form.querySelector("[data-new]")?.addEventListener("click", () => dishForm());
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const v = new FormData(form);
        const grams = v.getAll("g").map(decimal);
        const parts = v.getAll("food").map((food_id, i) => ({ food_id: String(food_id), g: grams[i] ?? 0 })).filter((p) => p.food_id || p.g);
        const kcal = decimal(v.get("kcal")), protein_g = decimal(v.get("protein"));
        if (await attempt(async () => {
          if (parts.some((p) => !p.food_id || !(p.g > 0 && p.g <= 5000))) throw new Error("ogni ingrediente vuole un cibo e i suoi grammi.");
          if (!parts.length && !(kcal !== null && kcal >= 0 && kcal <= 5000)) throw new Error("aggiungi gli ingredienti oppure le kcal stimate.");
          if (!parts.length && protein_g !== null && !(protein_g >= 0 && protein_g <= 500)) throw new Error("scrivi le proteine in grammi.");
          await api.saveDish({
            name: String(v.get("name")).trim(), meal: v.get("meal") as Meal, ingredients: parts, favorite: dish?.favorite ?? false,
            kcal: parts.length ? null : Math.round(kcal!), protein_g: parts.length || protein_g === null ? null : Math.round(protein_g),
          }, dish?.id);
        })) await render();
      });
      if (dish) deleting(form, () => api.deleteDish(dish.id));
      return form;
    }
    dishForm();
    foodForm();
  };
}
