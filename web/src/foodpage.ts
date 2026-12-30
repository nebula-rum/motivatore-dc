import type { Api, Meal, MealSet, Planned, Recipe } from "./api.ts";
import { message } from "./errors.ts";
import { AISLES, MEALS, foodKey, setRecipes, shoppingList } from "./food.ts";
import { IDEAS, SET_IDEAS, type Idea } from "./ideas.ts";
import { addDays, esc, monday, num, shortDate, today } from "./format.ts";

interface Page { api: Api; render: () => Promise<void> }
type Show = (main: HTMLElement) => void;

const MEAL_NAMES = Object.keys(MEALS) as Meal[];
const FILTERS: [string, string, (r: Idea) => boolean][] = [
  ["tutte", "Tutte", () => true],
  ...MEAL_NAMES.map((m) => [m, MEALS[m], (r: Idea) => r.meal === m] as [string, string, (r: Idea) => boolean]),
  ["portare", "Da portare", (r) => r.portable],
  ["veloci", "Entro 15 minuti", (r) => r.minutes !== null && r.minutes <= 15],
];
let filter = "tutte";
let week = ""; // the one being shopped for

export async function foodPage(page: Page, name: string, id?: string): Promise<Show> {
  week ||= monday(today());
  const show = name === "set" ? await setsPage(page) : name === "spesa" ? await shoppingPage(page)
    : id ? await recipePage(page, id) : await recipesPage(page);
  return (main) => {
    main.innerHTML = `<section class="page food"><p class="error" id="food-error" role="alert"></p><div id="food"></div></section>`;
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

const clicks = (host: HTMLElement, selector: string, action: (button: HTMLButtonElement) => Promise<unknown>) =>
  host.querySelectorAll<HTMLButtonElement>(selector).forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true; // a second press must not do it twice
    await action(b);
    b.disabled = false;
  }));

/** The second press deletes, so one slip does not. */
async function sure(button: HTMLButtonElement, action: () => Promise<unknown>): Promise<boolean> {
  if (button.dataset.sure) return attempt(action);
  button.dataset.sure = "1";
  button.textContent = "Conferma: elimina";
  return false;
}

const facts = (r: Idea) => [MEALS[r.meal], r.minutes === null ? "" : `${r.minutes} min`, r.portable ? "da portare" : "",
  r.kcal === null ? "" : `circa ${num(r.kcal)} kcal`, r.protein_g === null ? "" : `${num(r.protein_g)} g di proteine`].filter(Boolean).join(", ");
const total = (recipes: Idea[]) => `Circa ${num(recipes.reduce((s, r) => s + (r.kcal ?? 0), 0))} kcal e ${num(recipes.reduce((s, r) => s + (r.protein_g ?? 0), 0))} g di proteine in tutto`;
const without = ({ id: _, ...rest }: Recipe) => rest;
const weekText = () => `${shortDate(week)} – ${shortDate(addDays(week, 6))}`;

/** One more portion of each dish in the chosen week. */
async function plan(api: Api, ids: string[], portions = 1) {
  const now = await api.planned(week);
  await api.savePlanned(week, ids.map((id) => ({ recipe_id: id, portions: Math.min(50, (now.find((p) => p.recipe_id === id)?.portions ?? 0) + portions) })));
}

async function recipesPage({ api, render }: Page): Promise<Show> {
  const recipes = await api.recipes();
  const mine = [...recipes.filter((r) => r.favorite), ...recipes.filter((r) => !r.favorite)];
  const ideas = IDEAS.filter((i) => !recipes.some((r) => foodKey(r.name) === foodKey(i.name)));
  return (host) => {
    host.innerHTML = `<h1>Ricettario</h1>
      <div class="filters"><div role="group" aria-label="Filtra">${FILTERS.map(([key, label]) => `<button data-filter="${key}">${label}</button>`).join("")}</div></div>
      <div id="found"></div>`;
    const found = host.querySelector<HTMLElement>("#found")!;
    const draw = () => {
      host.querySelectorAll<HTMLElement>("[data-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === filter)));
      const fits = FILTERS.find(([key]) => key === filter)![2];
      const some = mine.filter(fits), more = ideas.filter(fits);
      found.innerHTML = `${some.length ? `<ul class="cards">${some.map((r) => `<li><div><a href="#/ricette/${r.id}">${esc(r.name)}</a><small>${facts(r)}</small></div>
          <button class="star" data-star="${r.id}" aria-pressed="${r.favorite}" aria-label="Preferita: ${esc(r.name)}">${r.favorite ? "★" : "☆"}</button></li>`).join("")}</ul>`
        : `<p class="sub">${recipes.length ? "Nessuna ricetta con questo filtro." : "Il ricettario è vuoto. Scegli dalle idee qui sotto quelle che ti piacciono, oppure scrivi la tua."}</p>`}
        <p><a class="more" href="#/ricette/nuova">Scrivi una ricetta</a></p>
        ${more.length ? `<h2>Idee da aggiungere</h2><p class="sub">Dosi per una persona. Calorie e proteine sono stime.</p>
          <ul class="cards">${more.map((r) => `<li><div><a href="#/ricette/idea-${IDEAS.indexOf(r)}">${esc(r.name)}</a><small>${facts(r)}</small></div>
          <button class="plain" data-add="${IDEAS.indexOf(r)}" aria-label="Aggiungi ${esc(r.name)}">Aggiungi</button></li>`).join("")}</ul>` : ""}`;
      clicks(found, "[data-star]", async (b) => {
        const recipe = recipes.find((r) => r.id === b.dataset.star)!;
        if (await attempt(() => api.saveRecipe({ ...without(recipe), favorite: !recipe.favorite }, recipe.id))) await render();
      });
      clicks(found, "[data-add]", async (b) => {
        if (await attempt(() => api.saveRecipe({ ...IDEAS[Number(b.dataset.add)]!, favorite: false }))) await render();
      });
    };
    host.querySelectorAll<HTMLElement>("[data-filter]").forEach((b) => b.addEventListener("click", () => { filter = b.dataset.filter!; draw(); }));
    draw();
  };
}

async function recipePage({ api, render }: Page, id: string): Promise<Show> {
  if (id === "nuova") return (host) => {
    host.innerHTML = `<a class="more" href="#/ricette">Ricettario</a><h1>Nuova ricetta</h1><div id="edit"></div>`;
    recipeForm(host.querySelector("#edit")!, null, async (recipe) => {
      const saved = await api.saveRecipe({ ...recipe, favorite: false });
      location.hash = `#/ricette/${saved}`;
    });
  };
  const idea = id.startsWith("idea-") ? IDEAS[Number(id.slice(5))] : undefined;
  const recipe = idea ? undefined : (await api.recipes()).find((r) => r.id === id);
  const r = idea ?? recipe;
  if (!r) throw new Error("Questa ricetta non esiste.");
  const lines = (text: string) => text.split("\n").filter((l) => l.trim()).map((l) => `<li>${esc(l)}</li>`).join("");
  return (host) => {
    host.innerHTML = `<a class="more" href="#/ricette">Ricettario</a><h1>${esc(r.name)}</h1><p class="sub">${facts(r)}</p>
      <div class="columns inner"><div><h2>Come si fa</h2>${r.steps.trim() ? `<ol class="lines">${lines(r.steps)}</ol>` : `<p class="sub">Nessun passaggio scritto.</p>`}</div>
        <div><h2>Per una persona</h2>${r.ingredients.trim() ? `<ul class="lines">${lines(r.ingredients)}</ul>` : `<p class="sub">Nessun ingrediente.</p>`}</div></div>
      ${recipe ? `<form id="plan"><h2>Metti in spesa</h2><p class="sub">Settimana ${weekText()}</p>
          <label>Porzioni<input name="portions" type="number" min="1" max="50" value="1" required inputmode="numeric"></label>
          <button class="primary">Aggiungi alla spesa</button> <span role="status"></span></form>
        <details><summary>Modifica la ricetta</summary><div id="edit"></div></details>`
        : `<p><button class="primary" id="take">Aggiungi al ricettario</button></p>`}`;
    clicks(host, "#take", () => attempt(async () => {
      location.hash = `#/ricette/${await api.saveRecipe({ ...idea!, favorite: false })}`;
    }));
    if (!recipe) return;
    const form = host.querySelector<HTMLFormElement>("#plan")!;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const portions = Number(new FormData(form).get("portions"));
      if (await attempt(() => plan(api, [id], portions)))
        form.querySelector("[role=status]")!.innerHTML = `Aggiunta. <a href="#/spesa">Vai alla spesa</a>`;
    });
    recipeForm(host.querySelector("#edit")!, recipe, async (changed) => {
      await api.saveRecipe({ ...changed, favorite: recipe.favorite }, id);
      await render();
    }, async () => {
      await api.deleteRecipe(id);
      location.hash = "#/ricette";
    });
  };
}

function recipeForm(host: HTMLElement, recipe: Recipe | null, save: (recipe: Idea) => Promise<void>, remove?: () => Promise<void>) {
  host.innerHTML = `<form>
    <label>Nome<input name="name" required maxlength="80" autocomplete="off" value="${esc(recipe?.name)}"></label>
    <label>Pasto<select name="meal">${MEAL_NAMES.map((m) => `<option value="${m}"${m === (recipe?.meal ?? "pranzo") ? " selected" : ""}>${MEALS[m]}</option>`).join("")}</select></label>
    <label>Minuti<input name="minutes" type="number" min="0" max="600" inputmode="numeric" value="${recipe?.minutes ?? ""}"></label>
    <label class="check"><input name="portable" type="checkbox"${recipe?.portable ? " checked" : ""}>Si può portare al lavoro</label>
    <label>Ingredienti per una persona, uno per riga<textarea name="ingredients" rows="6" maxlength="4000" placeholder="100 g pasta&#10;2 uova&#10;sale">${esc(recipe?.ingredients)}</textarea></label>
    <label>Come si fa, un passaggio per riga<textarea name="steps" rows="5" maxlength="8000">${esc(recipe?.steps)}</textarea></label>
    <label>kcal, se le sai<input name="kcal" type="number" min="0" max="5000" inputmode="numeric" value="${recipe?.kcal ?? ""}"></label>
    <label>Proteine in g, se le sai<input name="protein" type="number" min="0" max="500" inputmode="numeric" value="${recipe?.protein_g ?? ""}"></label>
    <button class="primary">Salva</button>${remove ? `<button type="button" class="plain" data-delete>Elimina</button>` : ""}</form>`;
  const form = host.querySelector("form")!;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = new FormData(form);
    const text = (name: string) => String(v.get(name) ?? "").trim();
    const whole = (name: string) => (text(name) ? Math.round(Number(text(name))) : null);
    await attempt(() => {
      if (!text("name")) throw new Error("scrivi un nome.");
      return save({
        name: text("name"), meal: text("meal") as Meal, minutes: whole("minutes"), portable: v.has("portable"),
        ingredients: text("ingredients").replace(/\r/g, ""), steps: text("steps").replace(/\r/g, ""), kcal: whole("kcal"), protein_g: whole("protein"),
      });
    });
  });
  if (remove) clicks(form, "[data-delete]", (b) => sure(b, remove));
}

async function setsPage({ api, render }: Page): Promise<Show> {
  const [sets, recipes] = await Promise.all([api.mealSets(), api.recipes()]);
  const ideas = SET_IDEAS.map((idea, i) => ({ ...idea, i })).filter((idea) => !sets.some((s) => s.name === idea.name));
  return (host) => {
    const names = (some: Idea[], href: (r: Idea) => string) =>
      `<ul class="lines">${some.map((r) => `<li>${MEALS[r.meal]}: <a href="#/ricette/${href(r)}">${esc(r.name)}</a></li>`).join("")}</ul>`;
    host.innerHTML = `<h1>Set di pasti</h1><p class="sub">Gruppi di piatti pronti per un tipo di giornata. Con un tocco vanno nella spesa.</p>
      ${sets.map((set) => {
        const some = setRecipes(set, recipes);
        return `<div class="set" data-set="${set.id}"><h2>${esc(set.name)}</h2>${set.note ? `<p>${esc(set.note)}</p>` : ""}
          ${some.length ? `${names(some, (r) => (r as Recipe).id)}<p class="sub">${total(some)}</p>` : `<p class="sub">Questo set è vuoto.</p>`}
          <button class="primary" data-plan="${set.id}"${some.length ? "" : " disabled"}>Aggiungi alla spesa</button><button class="plain" data-edit="${set.id}">Modifica</button> <span role="status"></span><div></div></div>`;
      }).join("")}
      ${recipes.length ? `<details><summary>Crea un set</summary><div id="new"></div></details>` : ""}
      ${ideas.length ? `<h2>Idee per le giornate di lavoro</h2><p class="sub">Aggiungendo un set, le sue ricette entrano anche nel ricettario.</p>
        ${ideas.map((idea) => {
          const some = idea.recipes.map((name) => IDEAS.find((r) => r.name === name)!);
          return `<div class="set"><h2>${esc(idea.name)}</h2><p>${esc(idea.note)}</p>${names(some, (r) => `idea-${IDEAS.indexOf(r)}`)}<p class="sub">${total(some)}</p>
            <button class="primary" data-take="${idea.i}">Aggiungi ai miei set</button></div>`;
        }).join("")}` : ""}`;

    const setForm = (box: HTMLElement, set?: MealSet) => {
      box.innerHTML = `<form><label>Nome<input name="name" required maxlength="80" autocomplete="off" value="${esc(set?.name)}"></label>
        <label>Nota<input name="note" maxlength="500" autocomplete="off" value="${esc(set?.note)}"></label>
        ${MEAL_NAMES.map((meal) => {
          const some = recipes.filter((r) => r.meal === meal);
          return some.length ? `<fieldset><legend>${MEALS[meal]}</legend>${some.map((r) => `<label class="check"><input type="checkbox" name="recipe" value="${r.id}"${set?.recipe_ids.includes(r.id) ? " checked" : ""}>${esc(r.name)}</label>`).join("")}</fieldset>` : "";
        }).join("")}
        <button class="primary">Salva</button>${set ? `<button type="button" class="plain" data-delete>Elimina</button>` : ""}</form>`;
      const form = box.querySelector("form")!;
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const v = new FormData(form);
        if (await attempt(() => {
          if (!v.has("recipe")) throw new Error("scegli almeno una ricetta.");
          return api.saveMealSet({ name: String(v.get("name")).trim(), note: String(v.get("note")).trim(), recipe_ids: v.getAll("recipe").map(String) }, set?.id);
        })) await render();
      });
      if (set) clicks(form, "[data-delete]", async (b) => { if (await sure(b, () => api.deleteMealSet(set.id))) await render(); });
    };
    const fresh = host.querySelector<HTMLElement>("#new");
    if (fresh) setForm(fresh);
    clicks(host, "[data-edit]", async (b) => {
      const box = b.parentElement!.querySelector<HTMLElement>(":scope > div")!;
      if (box.innerHTML) box.innerHTML = "";
      else setForm(box, sets.find((s) => s.id === b.dataset.edit)!);
    });
    clicks(host, "[data-plan]", async (b) => {
      const set = sets.find((s) => s.id === b.dataset.plan)!;
      if (await attempt(() => plan(api, setRecipes(set, recipes).map((r) => r.id))))
        b.parentElement!.querySelector("[role=status]")!.innerHTML = `Una porzione di ogni piatto aggiunta. <a href="#/spesa">Vai alla spesa</a>`;
    });
    clicks(host, "[data-take]", async (b) => {
      const idea = SET_IDEAS[Number(b.dataset.take)]!;
      if (await attempt(async () => {
        const ids: string[] = [];
        for (const name of idea.recipes) {
          const had = recipes.find((r) => foodKey(r.name) === foodKey(name));
          const id = had?.id ?? await api.saveRecipe({ ...IDEAS.find((r) => r.name === name)!, favorite: false });
          ids.push(id);
        }
        await api.saveMealSet({ name: idea.name, note: idea.note, recipe_ids: ids });
      })) await render();
    });
  };
}

async function shoppingPage({ api, render }: Page): Promise<Show> {
  const here = week;
  const [recipes, planned, marks] = await Promise.all([api.recipes(), api.planned(here), api.shopping(here)]);
  const known = new Map(recipes.map((r) => [r.id, r]));
  return (host) => {
    const wanted = shoppingList(planned, known);
    const done = new Set(marks.filter((m) => m.done).map((m) => m.name));
    const lines = [...wanted.map((l) => ({ ...l, manual: false })),
      ...marks.filter((m) => m.manual).map((m) => ({ key: m.name, name: m.name, aisle: "Aggiunti a mano", amount: "", manual: true }))];
    const dishes = planned.filter((p) => known.has(p.recipe_id)).sort((a, b) => known.get(a.recipe_id)!.name.localeCompare(known.get(b.recipe_id)!.name, "it"));
    host.innerHTML = `<h1>Spesa</h1><div class="week"><button class="plain" data-week="-7">Precedente</button><h2>${weekText()}</h2><button class="plain" data-week="7">Successiva</button></div>
      <h2>Piatti programmati</h2>
      ${dishes.length ? `<ul class="cards">${dishes.map((p) => { const r = known.get(p.recipe_id)!; return `<li><div><a href="#/ricette/${r.id}">${esc(r.name)}</a><small>${MEALS[r.meal]}</small></div>
        <span class="steps"><button data-less="${r.id}" aria-label="Una porzione in meno di ${esc(r.name)}">−</button><b aria-label="Porzioni">${p.portions}</b><button data-plus="${r.id}" aria-label="Una porzione in più di ${esc(r.name)}">+</button></span></li>`; }).join("")}</ul>`
        : `<p>Nessun piatto per questa settimana. Aggiungi un <a href="#/set">set di pasti</a> o una <a href="#/ricette">ricetta</a>.</p>`}
      ${recipes.length ? `<form id="dish"><label>Aggiungi un piatto<select name="recipe">${recipes.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join("")}</select></label><button class="primary">Aggiungi piatto</button></form>` : ""}
      <h2>Lista della spesa</h2><p class="sub" id="left" role="status"></p>
      <div class="shopping">${[...AISLES, "Aggiunti a mano"].map((aisle) => {
        const some = lines.filter((l) => l.aisle === aisle);
        return some.length ? `<section><h3>${aisle}</h3><ul>${some.map((l) => `<li><label class="check"><input type="checkbox" value="${esc(l.key)}"${l.manual ? " data-manual" : ""}${done.has(l.key) ? " checked" : ""}>
          <span>${esc(l.name)}</span><b>${l.amount}</b></label>${l.manual ? `<button class="plain" data-remove="${esc(l.key)}" aria-label="Togli ${esc(l.name)}">Togli</button>` : ""}</li>`).join("")}</ul></section>` : "";
      }).join("")}</div>
      <form id="extra"><label>Aggiungi altro alla lista<input name="name" maxlength="80" required autocomplete="off"></label><button class="primary">Aggiungi</button></form>`;

    host.querySelectorAll<HTMLElement>("[data-week]").forEach((b) => b.addEventListener("click", () => { week = addDays(week, Number(b.dataset.week)); render(); }));
    const change = (by: number) => async (b: HTMLButtonElement) => {
      const recipe_id = (b.dataset.less ?? b.dataset.plus)!;
      const now = planned.find((p) => p.recipe_id === recipe_id)!.portions;
      const next: Planned = { recipe_id, portions: Math.min(50, now + by) };
      if (await attempt(() => api.savePlanned(here, [next]))) await render();
    };
    clicks(host, "[data-less]", change(-1));
    clicks(host, "[data-plus]", change(1));
    host.querySelector<HTMLFormElement>("#dish")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const id = String(new FormData(event.target as HTMLFormElement).get("recipe"));
      if (await attempt(() => plan(api, [id]))) await render();
    });
    const boxes = [...host.querySelectorAll<HTMLInputElement>(".shopping input")];
    const count = () => {
      const left = boxes.filter((b) => !b.checked).length;
      host.querySelector("#left")!.textContent = !boxes.length ? "La lista si riempie da sola con i piatti programmati." : !left ? "Hai preso tutto."
        : left === 1 ? `Manca 1 prodotto su ${boxes.length}.` : `Mancano ${left} prodotti su ${boxes.length}.`;
    };
    count();
    boxes.forEach((box) => box.addEventListener("change", async () => {
      if (!(await attempt(() => api.saveShopping(here, { name: box.value, done: box.checked, manual: "manual" in box.dataset })))) box.checked = !box.checked;
      count();
    }));
    clicks(host, "[data-remove]", async (b) => { if (await attempt(() => api.deleteShopping(here, b.dataset.remove!))) await render(); });
    host.querySelector<HTMLFormElement>("#extra")!.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = String(new FormData(event.target as HTMLFormElement).get("name")).trim();
      if (!name) return;
      if (await attempt(() => {
        if (lines.some((l) => foodKey(l.name) === foodKey(name))) throw new Error(`${name} è già nella lista.`);
        return api.saveShopping(here, { name, done: false, manual: true });
      })) await render();
    });
  };
}
