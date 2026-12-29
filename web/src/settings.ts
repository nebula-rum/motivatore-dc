import type { Api, KeyProvider, Profile, SyncRun } from "./api.ts";
import { message } from "./errors.ts";
import { keyWorks } from "./satellite.ts";
import { THEMES, setTheme, theme, type Theme } from "./theme.ts";
import { addDays, date, esc, num, today } from "./format.ts";

const KEY_PAGE = "https://connect.garmin.com/app/settings/personalApiToken";

interface Page {
  api: Api;
  render: () => Promise<void>;
  syncText: (run: SyncRun | null) => string;
  showMe: (profile: Profile) => void;
  showNotices: () => Promise<void>;
}

/** Cuts the middle square out of a photo and makes it small enough to keep in the profile. */
async function smallSquare(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("questo file non si apre come immagine. Prova con un JPG o un PNG.");
  });
  const side = Math.min(image.width, image.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, 256, 256);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function settingsPage({ api, render, syncText, showMe, showNotices }: Page) {
  const [saved, email, connections, dates, run] = await Promise.all(
    [api.profile(), api.signedInAs(), api.connections(), api.keyDates(), api.lastSync()]);
  const since = connections.garmin;

  /** One form both to connect and to renew: a connected key can stay as it is while its date changes. */
  const keyFields = (provider: KeyProvider, connected: boolean, button: string) => `<form id="${provider}">
      <label>${connected ? "Nuova chiave" : "Chiave personale"}<input name="key" type="password" autocomplete="off" spellcheck="false" ${connected ? `placeholder="Lascia vuoto per tenere quella attuale"` : "required"}></label>
      <label>Scade il<input name="day" type="date" required min="${addDays(today(), -400)}" max="${addDays(today(), 400)}" value="${esc(dates[provider])}"></label>
      <button class="primary">${connected ? "Salva" : button}</button></form>`;

  return (main: HTMLElement) => {
    let profile = saved;
    main.innerHTML = `<section class="page"><h1>Impostazioni</h1><div class="settings">
      <section><h2>Profilo</h2><p class="sub">${esc(email)}</p>
        <div class="portrait"><span id="face"></span>
          <input id="file" type="file" accept="image/*" hidden>
          <span><button class="primary" id="pick">Scegli una foto</button><button class="plain" id="remove">Togli</button></span></div>
        <p class="error" id="photo-error" role="alert"></p>
        <form id="profile">
          <label>Nome<input id="name" maxlength="80" autocomplete="name" value="${esc(profile.display_name)}"></label>
          <label>Data di nascita<input id="birth" type="date" min="1900-01-01" max="${today()}" autocomplete="bday" value="${esc(profile.birth_date)}"></label>
          <label>Altezza in cm<input id="height" type="number" min="100" max="250" inputmode="numeric" value="${profile.height_cm ?? ""}"></label>
          <label>Obiettivo di peso in kg<input id="goal" inputmode="decimal" autocomplete="off" value="${profile.goal_kg === null ? "" : num(profile.goal_kg, 1)}"></label>
          <button class="primary">Salva</button> <span role="status"></span></form></section>
      <section><h2>Aspetto</h2><p class="sub">Il tema predefinito segue il chiaro o scuro del dispositivo. La scelta vale per questo browser.</p>
        <div class="themes" role="radiogroup" aria-label="Tema">${Object.entries(THEMES).map(([name, label]) => `<label data-theme="${name}">
          <input type="radio" name="theme" value="${name}"${name === theme() ? " checked" : ""}>${label}
          <i aria-hidden="true">${["band", "rule", "bar", "track", "ink"].map((color) => `<b style="background:var(--${color})"></b>`).join("")}</i></label>`).join("")}</div></section>
      <section><h2>Garmin Connect</h2>${since ? `
        <p>Collegato dal ${date(since)}. Attività, peso, sonno e battito arrivano due volte al giorno.${dates.garmin ? ` La chiave scade il ${date(dates.garmin)}.` : ""}</p>
        <p class="sub" id="garmin-state" role="status">${syncText(run)}</p>
        <button class="primary" id="sync">Aggiorna ora</button><button class="plain" id="disconnect">Scollega</button>
        <p class="gap">La scadenza è scritta nella <a href="${KEY_PAGE}" target="_blank" rel="noopener">pagina delle chiavi di Garmin</a>, dove puoi anche creare una chiave nuova.</p>
        ${keyFields("garmin", true, "")}` : `
        <p>Collega il tuo account per ricevere attività, peso, sonno e battito. Il sito può solo leggere i dati, non modificarli.</p>
        <ol><li>Apri la <a href="${KEY_PAGE}" target="_blank" rel="noopener">pagina delle chiavi di Garmin</a> e crea una chiave personale.</li>
          <li>Copiala e incollala qui sotto. Viene salvata cifrata e non è più visibile, nemmeno a te.</li></ol>
        ${keyFields("garmin", false, "Collega")}
        <p class="sub" id="garmin-state" role="status"></p>`}</section>
      <section><h2>Foto satellitari</h2><div id="photos"></div><p class="sub" id="photos-state" role="status"></p></section>
      <section><h2>Promemoria</h2><p>Il sito ti avvisa in ogni pagina da due settimane prima che una chiave scada.</p>${connections.resend ? `
        <p>Le email arrivano a ${esc(email)} due settimane prima, tre giorni prima e alla scadenza.</p><button class="plain" id="mail-off">Ferma le email</button>` : `
        <p>Per riceverlo anche per email serve un account gratuito di Resend, il servizio che le spedisce.</p>
        <ol><li><a href="https://resend.com/signup" target="_blank" rel="noopener">Crea l'account</a> con lo stesso indirizzo che usi qui, ${esc(email)}. Resend può scrivere solo a quello.</li>
          <li>Nella <a href="https://resend.com/api-keys" target="_blank" rel="noopener">pagina API keys</a> crea una chiave con il permesso Sending access.</li>
          <li>Incollala qui. Viene salvata cifrata e ricevi subito un'email di prova.</li></ol>
        <form id="mail"><label>Chiave di Resend<input name="key" type="password" required autocomplete="off" spellcheck="false"></label>
          <button class="primary">Attiva le email</button></form>`}
        <p class="sub" id="mail-state" role="status"></p></section>
      <section><h2>Strava e komoot</h2><p class="sub">Per ora non serve collegarli: le tue attività arrivano già da Garmin.</p></section>
      </div></section>`;
    const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) => main.querySelector<T>(selector)!;

    const drawFace = () => {
      const initial = (profile.display_name || email || "?")[0]!.toUpperCase();
      $("#face").outerHTML = profile.avatar
        ? `<img id="face" class="face" src="${esc(profile.avatar)}" alt="La tua foto">`
        : `<span id="face" class="face" aria-hidden="true">${esc(initial)}</span>`;
      $("#remove").hidden = !profile.avatar;
      showMe(profile);
    };
    const save = async (changes: Partial<Profile>) => {
      await api.saveProfile(changes);
      profile = { ...profile, ...changes };
      drawFace();
    };
    drawFace();

    const savePhoto = async (picture: () => Promise<string> | null) => {
      $("#photo-error").textContent = "";
      try {
        await save({ avatar: await picture() });
      } catch (error) {
        $("#photo-error").textContent = `Foto non salvata: ${message(error)}`;
      }
    };
    $("#pick").addEventListener("click", () => $("#file").click());
    $("#remove").addEventListener("click", () => savePhoto(() => null));
    $("#file").addEventListener("change", async () => {
      const file = $("#file").files?.[0];
      if (file) await savePhoto(() => smallSquare(file));
      $("#file").value = "";
    });

    $("#profile").addEventListener("submit", async (event) => {
      event.preventDefault();
      const status = $("#profile [role=status]");
      const goal = $("#goal").value.trim() ? Number($("#goal").value.trim().replace(",", ".")) : null;
      if (goal !== null && !(goal >= 30 && goal <= 300)) return void (status.textContent = "Scrivi un obiettivo tra 30 e 300 kg.");
      try {
        await save({
          display_name: $("#name").value.trim() || null,
          birth_date: $("#birth").value || null,
          height_cm: $("#height").value ? Number($("#height").value) : null,
          goal_kg: goal,
        });
        status.textContent = "Salvato";
      } catch (error) {
        status.textContent = `Non salvato: ${message(error)}`;
      }
    });

    const values = (form: string) => Object.fromEntries(
      [...new FormData($<HTMLFormElement>(form))].map(([name, value]) => [name, String(value).trim()])) as Record<string, string>;
    const saveDate = async (provider: KeyProvider, day: string | null) => {
      await api.saveKeyDate(provider, day);
      if (day) dates[provider] = day;
      else delete dates[provider];
      showNotices();
    };
    const drawPhotos = () => {
      const box = $("#photos"), told = $("#photos-state");
      box.innerHTML = profile.arcgis_key ? `<p>Le mappe usano le foto nitide di Esri.${dates.esri ? ` La chiave scade il ${date(dates.esri)}.` : ""}</p>
        <p class="gap">La scadenza è scritta nella pagina della chiave, in <a href="https://location.arcgis.com/" target="_blank" rel="noopener">My portal</a>, sotto Content.</p>
        ${keyFields("esri", true, "")}<button class="plain" id="photos-off">Togli la chiave</button>` : `
        <p>Le foto di base sono sfocate da vicino. Quelle di Esri sono molto più nitide e gratis fino a 2 milioni di riquadri al mese, ma serve una chiave.</p>
        <ol><li><a href="https://location.arcgis.com/sign-up/" target="_blank" rel="noopener">Crea un account gratuito ArcGIS Location Platform</a>. Lascia spento il pagamento a consumo (pay-as-you-go): oltre la soglia le foto si fermano e non paghi nulla.</li>
          <li>Apri My portal, poi Content, New item, Developer credentials, API key credentials e scegli Public application.</li>
          <li>Tra i privilegi scegli solo quelli delle mappe di base (Basemaps). Come referrer scrivi <b>${esc(location.origin)}</b> e come scadenza un anno.</li>
          <li>Genera la chiave e incollala qui. Sarà visibile nel tuo browser, per questo il referrer è importante.</li></ol>
        ${keyFields("esri", false, "Usa le foto nitide")}`;
      box.querySelector("#photos-off")?.addEventListener("click", async () => {
        try {
          await save({ arcgis_key: null });
          await saveDate("esri", null);
          told.textContent = "Chiave tolta. Tornano le foto di base.";
          drawPhotos();
        } catch (error) {
          told.textContent = `Chiave non tolta: ${message(error)}`;
        }
      });
      $("#esri").addEventListener("submit", async (event) => {
        event.preventDefault();
        const { key, day } = values("#esri");
        try {
          if (key) {
            told.textContent = "Controllo la chiave con Esri.";
            if (!(await keyWorks(key))) throw new Error("Esri non accetta la chiave. Controlla i privilegi e il referrer.");
            await save({ arcgis_key: key });
          }
          await saveDate("esri", day!);
          told.textContent = "Salvato.";
          drawPhotos();
        } catch (error) {
          told.textContent = `Non salvato: ${message(error)}`;
        }
      });
    };
    drawPhotos();
    $(".themes").addEventListener("change", (event) => setTheme((event.target as HTMLInputElement).value as Theme));

    const state = $("#garmin-state");
    const sync = async () => {
      state.textContent = "Aggiornamento in corso, la prima volta può volerci un minuto.";
      await api.syncNow();
    };
    /** Runs one Garmin action with its button off, then draws the page again. */
    const act = async (button: HTMLButtonElement, failed: string, action: () => Promise<void>) => {
      button.disabled = true;
      try {
        await action();
        if (state.isConnected) await render();
      } catch (error) {
        state.textContent = `${failed} ${message(error)}`;
        button.disabled = false;
      }
    };
    $("#garmin").addEventListener("submit", (event) => {
      event.preventDefault();
      act($<HTMLButtonElement>("#garmin button"), "Non salvato.", async () => {
        const { key, day } = values("#garmin");
        if (key) {
          state.textContent = "Controllo la chiave con Garmin.";
          await api.connectGarmin(key);
        }
        await saveDate("garmin", day!);
        // Connected: a problem with the first update shows in the page as its state.
        if (key) await sync().catch(console.error);
      });
    });
    main.querySelector<HTMLButtonElement>("#sync")?.addEventListener("click", (event) =>
      act(event.currentTarget as HTMLButtonElement, "Aggiornamento non riuscito.", sync));
    main.querySelector<HTMLButtonElement>("#disconnect")?.addEventListener("click", (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      if (!button.dataset.sure) {
        button.dataset.sure = "1";
        button.textContent = "Conferma: scollega Garmin";
        state.textContent = "I dati già arrivati restano. Per ricollegarti servirà di nuovo una chiave.";
        return;
      }
      act(button, "Garmin è ancora collegato.", async () => {
        await api.disconnectGarmin();
        await saveDate("garmin", null);
      });
    });

    const mail = async (button: HTMLButtonElement, action: () => Promise<void>) => {
      button.disabled = true;
      try {
        await action();
        await render();
      } catch (error) {
        $("#mail-state").textContent = message(error);
        button.disabled = false;
      }
    };
    main.querySelector("#mail")?.addEventListener("submit", (event) => {
      event.preventDefault();
      $("#mail-state").textContent = "Mando un'email di prova.";
      mail($<HTMLButtonElement>("#mail button"), () => api.connectMail(values("#mail").key!));
    });
    main.querySelector<HTMLButtonElement>("#mail-off")?.addEventListener("click", (event) =>
      mail(event.currentTarget as HTMLButtonElement, () => api.disconnectMail()));
  };
}
