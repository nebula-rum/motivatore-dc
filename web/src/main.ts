import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/600.css";
import "./themes.css";
import "./style.css";
import type { Activity, Api, Profile, Weight } from "./api.ts";
import { barChart, lineChart } from "./charts.ts";
import {
  SPORTS, addDays, date, daysBetween, esc, hours, kg, km, metres, monday, num, onePerDay, shortDate,
  sportGroup, today, trend, type SportGroup,
} from "./format.ts";
import { message, offline } from "./errors.ts";
import { keyNotices } from "./notices.ts";

const app = document.querySelector<HTMLElement>("#app")!;
const env = import.meta.env;
const live = Boolean(env.VITE_NEON_AUTH_URL && env.VITE_NEON_DATA_API_URL && env.VITE_API_URL);

let api: Api;
let cleanup: (() => void) | undefined;
let visit = 0; // guards against a slow page drawing over the one opened after it
let filter: SportGroup | "tutto" = "tutto";
let search = "";

/** The big parts of the site, each with its own pages. The first page is where the part opens. */
const PARTS: { name: string; pages: [string, string][] }[] = [
  { name: "Allenamento", pages: [["", "Panoramica"], ["attivita", "Attività"], ["peso", "Peso"]] },
  { name: "Alimentazione", pages: [["ricette", "Ricettario"], ["set", "Set di pasti"], ["spesa", "Spesa"]] },
];
const GEAR = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
  <path d="M10.1 5.1L10.3 2.1L13.7 2.1L13.9 5.1L15.5 5.7L17.8 3.8L20.2 6.2L18.3 8.5L18.9 10.1L21.9 10.3L21.9 13.7L18.9 13.9L18.3 15.5L20.2 17.8L17.8 20.2L15.5 18.3L13.9 18.9L13.7 21.9L10.3 21.9L10.1 18.9L8.5 18.3L6.2 20.2L3.8 17.8L5.7 15.5L5.1 13.9L2.1 13.7L2.1 10.3L5.1 10.1L5.7 8.5L3.8 6.2L6.2 3.8L8.5 5.7Z"/><circle cx="12" cy="12" r="3.2"/></svg>`;

async function start() {
  api = live && !new URLSearchParams(location.search).has("demo")
    ? (await import("./neon.ts")).neonApi({ auth: env.VITE_NEON_AUTH_URL, data: env.VITE_NEON_DATA_API_URL, api: env.VITE_API_URL })
    : (await import("./demo.ts")).demoApi();
  addEventListener("hashchange", render);
  await render();
}

async function render() {
  await draw(true);
}

/** Draws the current page. A dropped connection gets one more try before the person sees it. */
async function draw(again: boolean) {
  const mine = ++visit;
  cleanup?.();
  cleanup = undefined;
  try {
    if (!(await api.signedInAs())) {
      if (mine === visit) loginPage();
      return;
    }
    const [page = "", id] = location.hash.replace(/^#\/?/, "").split("/");
    if (!app.querySelector("main")) shell();
    const part = PARTS.find((p) => p.pages.some(([path]) => path === page));
    app.querySelector("#pages")!.innerHTML = (part?.pages ?? []).map(([path, label]) => `<a href="#/${path}">${label}</a>`).join("");
    app.querySelectorAll("#pages a, .gear").forEach((a) =>
      a.toggleAttribute("aria-current", a.getAttribute("href") === `#/${page}`));
    app.querySelectorAll("#parts a").forEach((a) => a.toggleAttribute("aria-current", a.textContent === part?.name));
    const main = app.querySelector("main")!;
    main.setAttribute("aria-busy", "true");
    const show = page === "attivita" ? (id ? await activityPage(id) : await activitiesPage())
      : page === "peso" ? await weightPage()
      : PARTS[1]!.pages.some(([path]) => path === page) ? await (await import("./foodpage.ts")).foodPage({ api, render }, page, id)
      : page === "impostazioni" ? await (await import("./settings.ts")).settingsPage({ api, render, syncText, showMe, showNotices }) : await overviewPage();
    if (mine !== visit) return;
    main.removeAttribute("aria-busy");
    show(main);
    scrollTo(0, 0);
  } catch (error) {
    if (mine !== visit) return;
    if (again && offline(error)) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (mine === visit) await draw(false);
      return;
    }
    console.error(error);
    const main = app.querySelector("main") ?? app;
    main.innerHTML = `<section class="empty"><h1>Dati non caricati</h1><p>${esc(message(error))}</p><button class="primary" id="again">Riprova</button></section>`;
    main.querySelector("#again")!.addEventListener("click", render);
  }
}

function shell() {
  app.innerHTML = `
    ${api.demo ? `<p class="demo">Dati inventati, per provare il sito. Niente viene salvato.</p>` : ""}
    <header><nav id="parts" aria-label="Sezioni">${PARTS.map((p) => `<a href="#/${p.pages[0]![0]}">${p.name}</a>`).join("")}</nav>
      <div class="mine"><span id="me"></span><button id="out">Esci</button>
        <a class="gear" href="#/impostazioni" aria-label="Impostazioni" title="Impostazioni">${GEAR}</a></div>
      <nav id="pages" aria-label="Pagine"></nav></header>
    <div id="notices" role="status"></div><main></main>`;
  showNotices();
  api.profile().then(showMe, () => {}); // a missing picture must not stop the page
  app.querySelector("#out")!.addEventListener("click", async () => {
    await api.signOut();
    app.innerHTML = "";
    location.hash = "#/";
    render();
  });
}

/** Keys that expired or soon will, on every page. */
async function showNotices() {
  try {
    const [profile, connections, dates] = await Promise.all([api.profile(), api.connections(), api.keyDates()]);
    const list = keyNotices([...(connections.garmin ? ["garmin" as const] : []), ...(profile.arcgis_key ? ["esri" as const] : [])], dates, today());
    const box = app.querySelector("#notices");
    if (box) box.innerHTML = list.map((text) => `<p>${esc(text)} <a href="#/impostazioni">Apri le impostazioni</a></p>`).join("");
  } catch (error) {
    console.error(error); // the page itself says when there is no connection
  }
}

function showMe(profile: Profile) {
  const me = app.querySelector("#me");
  if (me) me.innerHTML = profile.avatar ? `<img src="${esc(profile.avatar)}" alt="" width="36" height="36">` : "";
}

function loginPage() {
  app.innerHTML = `<div class="login"><form id="login">
      <h1>Allenamento</h1>
      <label>Email<input id="email" type="email" autocomplete="username" required></label>
      <label>Password<input id="password" type="password" autocomplete="current-password" minlength="8" required></label>
      <p class="error" role="alert"></p>
      <button class="primary">Entra</button>
    </form></div>`;
  const form = app.querySelector("form")!;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const [email, password] = ["#email", "#password"].map((s) => form.querySelector<HTMLInputElement>(s)!.value);
    form.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      await api.signIn(email!, password!);
      app.innerHTML = "";
      await render();
    } catch (error) {
      form.querySelector(".error")!.textContent = `Accesso non riuscito: ${message(error)}`;
      form.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  });
}

const sum = (list: Activity[], field: "duration_s" | "distance_m" | "ascent_m") =>
  list.reduce((total, a) => total + (a[field] ?? 0), 0);

async function overviewPage() {
  const [activities, weights, days, run] = await Promise.all([api.activities(), api.weights(), api.days(), api.lastSync()]);
  return (main: HTMLElement) => {
    const thisWeek = monday(today());
    const weeks = Array.from({ length: 12 }, (_, i) => addDays(thisWeek, (i - 11) * 7)).map((start) => ({
      start,
      list: activities.filter((a) => monday(a.start_local) === start),
    }));
    const week = activities.filter((a) => a.start_local.slice(0, 10) > addDays(today(), -7));
    const points = onePerDay(weights);
    const line = trend(points);
    const monthAgo = points.findLastIndex((w) => w.day <= addDays(today(), -28));
    const change = monthAgo >= 0 ? line.at(-1)! - line[monthAgo]! : null;
    const night = days.find((d) => d.sleep_s);
    const resting = days.find((d) => d.resting_hr);

    main.innerHTML = `
      <section class="band"><div>
        <h1>Ultimi 7 giorni</h1>
        <dl class="figures">
          <div><dt>Tempo</dt><dd>${hours(sum(week, "duration_s"))}</dd></div>
          <div><dt>Distanza</dt><dd>${km(sum(week, "distance_m"))}</dd></div>
          <div><dt>Dislivello</dt><dd>${metres(sum(week, "ascent_m"))}</dd></div>
          <div><dt>Attività</dt><dd>${week.length}</dd></div>
        </dl></div></section>
      <div class="columns">
        <section><h2>Ore a settimana</h2><p class="sub">Ultime 12 settimane, dal lunedì</p><div id="weeks"></div></section>
        <section><h2>Peso</h2>
          ${points.length ? `<p class="big">${kg(line.at(-1)!)}</p>
            <p class="sub">Media smussata${change === null ? "" : `, ${change > 0 ? "+" : "−"}${kg(Math.abs(change))} in quattro settimane`}</p>
            <div id="weight"></div>` : `<p class="sub">Nessun peso registrato.</p><a class="more" href="#/peso">Aggiungi il primo</a>`}
        </section>
      </div>
      <div class="columns">
        <section><h2>Ultime attività</h2>${list(activities.slice(0, 5))}<a class="more" href="#/attivita">Tutte le attività</a></section>
        <section><h2>Recupero</h2>
          <dl class="pairs">
            <div><dt>Sonno</dt><dd>${night ? `${hours(night.sleep_s)}${night.sleep_score ? `, punteggio ${night.sleep_score}` : ""}` : "–"}</dd></div>
            <div><dt>Battito a riposo</dt><dd>${resting ? `${resting.resting_hr} bpm` : "–"}</dd></div>
          </dl>
          <h2>Garmin</h2><p class="sub" id="sync-state" role="status">${syncText(run)}</p>
          <button class="primary" id="sync">Aggiorna adesso</button></section>
      </div>`;

    barChart(main.querySelector("#weeks")!, weeks.map(({ start, list }, i) => ({
      label: i % 2 ? shortDate(start) : "",
      value: sum(list, "duration_s") / 3600,
      readout: `Dal ${shortDate(start)}: ${hours(sum(list, "duration_s"))}, ${km(sum(list, "distance_m"))}`,
      current: start === thisWeek,
    })), "Ore di attività a settimana", (v) => `${num(v)} h`);
    if (points.length) weightChart(main.querySelector("#weight")!, points.slice(-60), line.slice(-60), 150);

    const button = main.querySelector<HTMLButtonElement>("#sync")!;
    const state = main.querySelector("#sync-state")!;
    button.addEventListener("click", async () => {
      button.disabled = true;
      state.textContent = "Aggiornamento in corso, può volerci un minuto.";
      try {
        const result = await api.syncNow();
        if (result.status === "busy") state.textContent = "Un aggiornamento è già in corso.";
        else if (state.isConnected) await render();
      } catch (error) {
        state.textContent = `Aggiornamento non riuscito. ${message(error)}`;
      }
      button.disabled = false;
    });
  };
}

function syncText(run: Awaited<ReturnType<Api["lastSync"]>>): string {
  if (!run) return "Mai aggiornato.";
  const when = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(run.started_at));
  if (run.status === "running") return `Aggiornamento in corso dalle ${when}.`;
  const left = run.files_left ? ` Mancano ancora ${run.files_left} tracce, arrivano ai prossimi aggiornamenti.` : "";
  if (run.status === "ok") return `Aggiornato: ${when}.${left}`;
  const hint = /40[13]/.test(run.message ?? "") ? " Forse la chiave Garmin è scaduta." : "";
  return `${run.status === "failed" ? "Non riuscito" : "Aggiornato solo in parte"}: ${when}. ${esc(run.message)}.${hint}${left}`;
}

const list = (activities: Activity[]) => activities.length ? `<table class="list">
  <thead><tr><th>Attività</th><th>Tempo</th><th>Distanza</th><th>Dislivello</th></tr></thead>
  <tbody>${activities.map((a) => `<tr>
    <td><a href="#/attivita/${a.id}">${esc(a.name)}</a><small>${date(a.start_local, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}, ${SPORTS[sportGroup(a.sport)].toLowerCase()}</small></td>
    <td>${hours(a.duration_s)}</td><td>${km(a.distance_m)}</td><td>${metres(a.ascent_m)}</td></tr>`).join("")}</tbody></table>`
  : `<p class="sub">Nessuna attività.</p>`;

async function activitiesPage() {
  const activities = await api.activities();
  return (main: HTMLElement) => {
    const groups = (Object.keys(SPORTS) as SportGroup[]).filter((g) => activities.some((a) => sportGroup(a.sport) === g));
    if (filter !== "tutto" && !groups.includes(filter)) filter = "tutto";
    let shown = 50;
    main.innerHTML = `<section class="page"><h1>Attività</h1>
      <div class="filters"><div role="group" aria-label="Sport">
        ${(["tutto", ...groups] as const).map((g) => `<button data-group="${g}">${g === "tutto" ? "Tutto" : SPORTS[g]}</button>`).join("")}</div>
        <input id="search" type="search" placeholder="Cerca per nome" aria-label="Cerca per nome" value="${esc(search)}"></div>
      <div id="results"></div></section>`;
    const results = main.querySelector("#results")!;
    const draw = () => {
      main.querySelectorAll<HTMLElement>("[data-group]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.group === filter)));
      const found = activities.filter((a) =>
        (filter === "tutto" || sportGroup(a.sport) === filter) && a.name.toLowerCase().includes(search.toLowerCase()));
      results.innerHTML = `<p class="sub">${num(found.length)} attività, ${hours(sum(found, "duration_s"))}, ${km(sum(found, "distance_m"))}, ${metres(sum(found, "ascent_m"))} di dislivello</p>
        ${list(found.slice(0, shown))}${found.length > shown ? `<button class="plain" id="more">Mostra altre</button>` : ""}`;
      results.querySelector("#more")?.addEventListener("click", () => { shown += 50; draw(); });
    };
    main.querySelectorAll<HTMLElement>("[data-group]").forEach((b) =>
      b.addEventListener("click", () => { filter = b.dataset.group as typeof filter; shown = 50; draw(); }));
    main.querySelector<HTMLInputElement>("#search")!.addEventListener("input", (event) => {
      search = (event.target as HTMLInputElement).value;
      shown = 50;
      draw();
    });
    draw();
  };
}

async function activityPage(id: string) {
  const activity = (await api.activities()).find((a) => a.id === id);
  if (!activity) throw new Error("Questa attività non esiste.");
  const a = activity;
  const [track, key] = await Promise.all([
    a.file_status === "stored" ? api.track(id) : null,
    a.has_gps ? api.profile().then((profile) => profile.arcgis_key, () => null) : null, // only makes the photos sharper
  ]);
  const maps = track && a.has_gps ? await import("./map.ts") : null;
  return (main: HTMLElement) => {
    const speed = a.avg_speed_mps && a.distance_m ? `${num(a.avg_speed_mps * 3.6, 1)} km/h` : null;
    const facts: [string, string | null][] = [
      ["Tempo", hours(a.duration_s)], ["In movimento", a.moving_s ? hours(a.moving_s) : null],
      ["Distanza", a.distance_m ? km(a.distance_m) : null], ["Dislivello", a.ascent_m ? metres(a.ascent_m) : null],
      ["Velocità media", speed], ["Battito medio", a.avg_hr ? `${num(a.avg_hr)} bpm` : null],
      ["Battito massimo", a.max_hr ? `${num(a.max_hr)} bpm` : null], ["Potenza media", a.avg_power_w ? `${num(a.avg_power_w)} W` : null],
      ["Calorie", a.calories ? `${num(a.calories)} kcal` : null],
    ];
    const missing = { pending: "La traccia arriva con uno dei prossimi aggiornamenti.", none: "Garmin non ha una traccia per questa attività.", failed: "Il file di Garmin non è leggibile.", stored: "" }[a.file_status];
    main.innerHTML = `<section class="page"><a class="more" href="#/attivita">Tutte le attività</a>
      <h1>${esc(a.name)}</h1><p class="sub">${date(a.start_local, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ore ${a.start_local.slice(11, 16)}</p></section>
      ${maps ? `<div class="map-place"><div class="shade"></div><div id="map" class="map" aria-label="Mappa della traccia"></div></div>` : ""}
      <section class="page">${missing ? `<p class="sub">${missing}</p>` : ""}<div id="profiles"></div>
      <div class="columns inner"><div><h2>Numeri</h2><dl class="pairs">${facts.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl></div>
      <form id="notes"><h2>Com'è andata</h2>
        <label>Sforzo, da 1 a 10<input id="effort" type="number" min="1" max="10" inputmode="numeric" value="${a.effort ?? ""}"></label>
        <label>Mal di schiena, da 0 a 10<input id="back" type="number" min="0" max="10" inputmode="numeric" value="${a.back_pain ?? ""}"></label>
        <label>Note<textarea id="note" rows="3" maxlength="2000">${esc(a.note)}</textarea></label>
        <button class="primary">Salva</button> <span role="status"></span></form></div></section>`;

    const notes = main.querySelector<HTMLFormElement>("#notes")!;
    notes.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = (s: string) => notes.querySelector<HTMLInputElement>(s)!.value.trim();
      const status = notes.querySelector("[role=status]")!;
      try {
        await api.saveNotes(id, {
          effort: value("#effort") ? Number(value("#effort")) : null,
          back_pain: value("#back") ? Number(value("#back")) : null,
          note: value("#note") || null,
        });
        status.textContent = "Salvato";
      } catch (error) {
        status.textContent = `Non salvato: ${message(error)}`;
      }
    });

    if (!track) return;
    const byDistance = track.distance_m.every((v) => v !== null) && track.distance_m.at(-1)! > 0;
    const x = byDistance ? (track.distance_m as number[]).map((m) => m / 1000) : track.time_s.map((s) => s / 60);
    const where = (i: number) => (byDistance ? `${num(x[i]!, 1)} km` : `${num(x[i]!)} min`);
    const linked: { show(i: number | null): void }[] = [];
    const hover = (index: number | null) => linked.forEach((item) => item.show(index));
    const host = main.querySelector("#profiles")!;
    const kmh = track.speed_mps.map((v) => (v === null ? null : v * 3.6));
    for (const [title, values, unit, minSpan, area] of [
      ["Altitudine", track.altitude_m, "m", 40, true], ["Battito", track.heart_rate, "bpm", 20, false],
      ["Velocità", byDistance ? kmh : [], "km/h", 5, false], ["Potenza", track.power_w, "W", 50, false],
    ] as [string, (number | null)[], string, number, boolean][]) {
      if (!values.some((v) => v !== null)) continue;
      const heading = document.createElement("h2");
      heading.textContent = `${title} (${unit})`;
      const box = document.createElement("div");
      host.append(heading, box);
      linked.push(lineChart(box, {
        x, lines: [{ values, className: "main", area }], height: area ? 190 : 130, minSpan, label: `${title} lungo il percorso`,
        formatX: (v) => `${num(v)} ${byDistance ? "km" : "min"}`, formatY: (v) => num(v), onHover: hover,
        readout: (i) => `<b>${values[i] === null ? "–" : `${num(values[i]!)} ${unit}`}</b> a ${where(i)}`,
      }));
    }
    if (maps) {
      const map = maps.trackMap(main.querySelector("#map")!, track, hover, key);
      linked.push(map);
      cleanup = map.remove;
    }
  };
}

function weightChart(host: HTMLElement, points: Weight[], line: number[], height: number) {
  const first = points[0]!.day;
  lineChart(host, {
    x: points.map((p) => daysBetween(first, p.day)), height, minSpan: 3, label: "Peso nel tempo",
    lines: [{ values: points.map((p) => p.kg), className: "soft", dots: true }, { values: line, className: "main" }],
    formatX: (v) => shortDate(addDays(first, v)), formatY: (v) => num(v, v % 1 ? 1 : 0),
    readout: (i) => `<b>${kg(line[i]!)}</b> media, ${kg(points[i]!.kg)} il ${shortDate(points[i]!.day)}`,
  });
}

function toGoal(now: number, goal: number): string {
  const left = Math.round((now - goal) * 10) / 10;
  return left === 0 ? `Sei al tuo obiettivo di ${kg(goal)}.` : `Obiettivo ${kg(goal)}: ${left > 0 ? "sei sopra" : "sei sotto"} di ${kg(Math.abs(left))}.`;
}

async function weightPage() {
  const [weights, { goal_kg: goal }] = await Promise.all([api.weights(), api.profile()]);
  return (main: HTMLElement) => {
    const points = onePerDay(weights);
    const line = trend(points);
    main.innerHTML = `<section class="page"><h1>Peso</h1>
      ${points.length ? `<p class="big">${kg(line.at(-1)!)}</p><p class="sub">La linea toglie gli alti e bassi di ogni giorno. I punti sono le pesate.</p>${goal ? `<p>${toGoal(line.at(-1)!, goal)}</p>` : ""}<div id="chart"></div>`
        : `<p class="sub">Aggiungi la prima pesata, oppure collega Garmin.</p>`}
      <div class="columns inner">
        <form id="add"><h2>Nuova pesata</h2>
          <label>Giorno<input id="day" type="date" required max="${today()}" value="${today()}"></label>
          <label>Peso in kg<input id="kg" type="text" inputmode="decimal" required autocomplete="off"></label>
          <p class="error" role="alert"></p><button class="primary">Salva</button></form>
        <div><h2>Pesate</h2><table class="list weights"><thead><tr><th>Giorno</th><th>Peso</th><th>Origine</th><th></th></tr></thead><tbody>
          ${[...weights].reverse().slice(0, 30).map((w) => `<tr><td>${date(w.day)}</td><td>${kg(w.kg)}</td><td>${w.source === "garmin" ? "Garmin" : "A mano"}</td>
            <td>${w.source === "manual" ? `<button class="plain" data-delete="${w.id}" aria-label="Elimina la pesata del ${date(w.day)}">Elimina</button>` : ""}</td></tr>`).join("")}
        </tbody></table></div></div></section>`;
    if (points.length) weightChart(main.querySelector("#chart")!, points, line, 260);

    const form = main.querySelector<HTMLFormElement>("#add")!;
    const error = form.querySelector(".error")!;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = Number(form.querySelector<HTMLInputElement>("#kg")!.value.trim().replace(",", "."));
      if (!(value >= 30 && value <= 300)) return void (error.textContent = "Scrivi un peso tra 30 e 300 kg, per esempio 104,5.");
      try {
        await api.saveWeight(form.querySelector<HTMLInputElement>("#day")!.value, value);
        await render();
      } catch (problem) {
        error.textContent = `Non salvato: ${message(problem)}`;
      }
    });
    main.querySelectorAll<HTMLElement>("[data-delete]").forEach((b) => b.addEventListener("click", async () => {
      try {
        await api.deleteWeight(b.dataset.delete!);
        await render();
      } catch (problem) {
        error.textContent = `Non eliminato: ${message(problem)}`;
      }
    }));
  };
}

start();
