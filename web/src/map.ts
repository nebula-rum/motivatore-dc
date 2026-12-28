import { LngLatBounds, Map, Marker, NavigationControl, ScaleControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Track } from "./api.ts";
import { nearest } from "./charts.ts";

setWorkerUrl(workerUrl);
const STYLE = "https://tiles.openfreemap.org/styles/liberty";

export function trackMap(host: HTMLElement, track: Track, onHover: (index: number | null) => void) {
  const at: number[] = [];
  const points: [number, number][] = [];
  track.lat.forEach((lat, i) => {
    const lng = track.lng[i];
    if (lat === null || lng == null) return;
    at.push(i);
    points.push([lng, lat]);
  });
  const bounds = points.reduce((box, point) => box.extend(point), new LngLatBounds(points[0], points[0]));
  const map = new Map({ container: host, style: STYLE, bounds, fitBoundsOptions: { padding: 40 }, cooperativeGestures: true });
  map.addControl(new NavigationControl(), "top-right");
  map.addControl(new ScaleControl());

  const addTrack = () => {
    if (map.getSource("track")) return;
    map.addSource("track", {
      type: "geojson",
      data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } },
    });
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
