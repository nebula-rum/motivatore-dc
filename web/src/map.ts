import { FullscreenControl, LngLatBounds, Map, Marker, NavigationControl, ScaleControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Track } from "./api.ts";
import { nearest } from "./charts.ts";
import { BLURRY, sharp } from "./satellite.ts";

setWorkerUrl(workerUrl);
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const REMEMBER = "map-satellite";
const ITALIAN = {
  "AttributionControl.ToggleAttribution": "Mostra le fonti", "FullscreenControl.Enter": "Apri la mappa grande",
  "FullscreenControl.Exit": "Chiudi la mappa grande", "NavigationControl.ResetBearing": "Trascina per ruotare, clicca per il nord",
  "NavigationControl.ZoomIn": "Ingrandisci", "NavigationControl.ZoomOut": "Riduci",
  "CooperativeGesturesHandler.WindowsHelpText": "Usa Ctrl e la rotella per ingrandire la mappa",
  "CooperativeGesturesHandler.MacHelpText": "Usa ⌘ e la rotella per ingrandire la mappa",
  "CooperativeGesturesHandler.MobileHelpText": "Usa due dita per muovere la mappa",
};

export function trackMap(host: HTMLElement, track: Track, onHover: (index: number | null) => void, key: string | null) {
  const at: number[] = [];
  const points: [number, number][] = [];
  track.lat.forEach((lat, i) => {
    const lng = track.lng[i];
    if (lat === null || lng == null) return;
    at.push(i);
    points.push([lng, lat]);
  });
  const bounds = points.reduce((box, point) => box.extend(point), new LngLatBounds(points[0], points[0]));
  const map = new Map({ container: host, style: STYLE, bounds, fitBoundsOptions: { padding: 40 }, cooperativeGestures: true, locale: ITALIAN });
  // "Pseudo" keeps the map in the page: style.css opens it as a large popup under the top bar.
  const large = new FullscreenControl({ pseudo: true });
  map.addControl(large, "top-right");
  const close = () => host.querySelector<HTMLElement>(".maplibregl-ctrl-shrink")?.click();
  const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
  large.on("fullscreenstart", () => {
    const bar = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
    host.style.setProperty("--bar-bottom", `${bar}px`);
    document.addEventListener("keydown", escape);
  });
  large.on("fullscreenend", () => document.removeEventListener("keydown", escape));
  host.parentElement!.querySelector(".shade")?.addEventListener("click", close);
  map.addControl(new NavigationControl(), "top-right");
  map.addControl(new ScaleControl());

  let satellite = localStorage.getItem(REMEMBER) === "1";
  const visibility = () => (satellite ? "visible" : "none");
  const button = document.createElement("button");
  const element = document.createElement("div");
  element.className = "maplibregl-ctrl maplibregl-ctrl-group";
  element.append(button);
  button.type = "button";
  button.className = "satellite";
  button.textContent = "Satellite";
  button.setAttribute("aria-pressed", String(satellite));
  button.addEventListener("click", () => {
    satellite = !satellite;
    button.setAttribute("aria-pressed", String(satellite));
    localStorage.setItem(REMEMBER, satellite ? "1" : "0");
    if (map.getLayer("satellite")) map.setLayoutProperty("satellite", "visibility", visibility());
  });
  map.addControl({ onAdd: () => element, onRemove: () => element.remove() }, "top-left");

  let below: string | undefined;
  const addSatellite = (source: typeof BLURRY) => {
    map.addSource("satellite", source);
    map.addLayer({ id: "satellite", type: "raster", source: "satellite", layout: { visibility: visibility() } }, below);
  };
  // An expired key must not leave the map empty. Error 404 only means that a place has no closer photo.
  let refused = !key;
  map.on("error", (event) => {
    const { sourceId, error } = event as unknown as { sourceId?: string; error: { status?: number } };
    if (refused || sourceId !== "satellite" || error.status === 404) return;
    refused = true;
    map.removeLayer("satellite");
    map.removeSource("satellite");
    addSatellite(BLURRY);
    const note = document.createElement("p");
    note.className = "page error";
    note.setAttribute("role", "status");
    note.innerHTML = `Le foto nitide di Esri non arrivano, forse la chiave è scaduta. Puoi cambiarla nelle <a href="#/impostazioni">impostazioni</a>.`;
    host.parentElement!.after(note);
  });

  const addTrack = () => {
    if (map.getSource("track")) return;
    // Above every drawn road and building, under the place names, so they stay readable on the photo.
    const layers = map.getStyle().layers;
    below = layers[layers.findLastIndex((layer) => layer.type !== "symbol") + 1]?.id;
    addSatellite(key ? sharp(key) : BLURRY);
    map.addSource("track", {
      type: "geojson",
      data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } },
    });
    below ??= "track-edge";
    const layout = { "line-join": "round", "line-cap": "round" } as const;
    map.addLayer({ id: "track-edge", type: "line", source: "track", layout, paint: { "line-color": "#fff", "line-width": 8 } });
    map.addLayer({ id: "track", type: "line", source: "track", layout, paint: { "line-color": "#e2440f", "line-width": 4 } });
  };
  map.on("load", addTrack);

  // If the background cannot be reached, the track is still worth seeing on a plain ground.
  let loaded = false;
  map.once("style.load", () => (loaded = true));
  map.on("error", () => {
    if (loaded) return;
    loaded = true;
    host.classList.add("no-tiles");
    map.setStyle({ version: 8, sources: {}, layers: [] });
    map.once("style.load", addTrack);
  });

  const pin = (className: string, point: [number, number]) => {
    const element = document.createElement("i");
    element.className = `pin ${className}`;
    return new Marker({ element }).setLngLat(point).addTo(map);
  };
  pin("end", points.at(-1)!);
  pin("start", points[0]!);
  const cursor = pin("here", points[0]!);
  cursor.getElement().hidden = true;

  map.on("mousemove", (event) => {
    let best = -1, distance = 30 ** 2;
    points.forEach((point, i) => {
      const p = map.project(point);
      const d = (p.x - event.point.x) ** 2 + (p.y - event.point.y) ** 2;
      if (d < distance) [best, distance] = [i, d];
    });
    onHover(best < 0 ? null : at[best]!);
  });
  map.on("mouseout", () => onHover(null));

  return {
    show(index: number | null) {
      cursor.getElement().hidden = index === null;
      if (index !== null) cursor.setLngLat(points[nearest(at, index)]!);
    },
    remove: () => map.remove(),
  };
}
