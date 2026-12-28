/** Small SVG charts, drawn at the real width of their box and redrawn when it changes. */
export interface Line { values: (number | null)[]; className: string; area?: boolean; dots?: boolean }
interface LineChart {
  x: number[];
  lines: Line[];
  height?: number;
  label: string;
  formatX: (x: number) => string;
  formatY: (y: number) => string;
  /** What to show for the point under the cursor. */
  readout: (index: number) => string;
  onHover?: (index: number | null) => void;
  minSpan?: number;
}

const niceStep = (span: number, count: number) => {
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => step >= raw)!;
};
function ticks(min: number, max: number, count: number): number[] {
  const step = niceStep(max - min || 1, count);
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function onResize(host: HTMLElement, draw: () => void) {
  let width = 0;
  new ResizeObserver(() => {
    if (host.clientWidth === width || !host.clientWidth) return;
    width = host.clientWidth;
    draw();
  }).observe(host);
}

export function lineChart(host: HTMLElement, chart: LineChart) {
  const height = chart.height ?? 200;
  const pad = { l: 48, r: 12, t: 12, b: 26 };
  host.classList.add("chart");
  host.innerHTML = `<svg role="img" tabindex="0" aria-label="${chart.label}" height="${height}"></svg><output class="tip" hidden></output>`;
  const svg = host.querySelector("svg")!;
  const tip = host.querySelector<HTMLElement>(".tip")!;
  const { x } = chart;
  const x0 = x[0]!, x1 = x.at(-1)!;
  const known = chart.lines.flatMap((line) => line.values).filter((v): v is number => v !== null);
  let lo = Math.min(...known), hi = Math.max(...known);
  const extra = Math.max((hi - lo) * 0.08, ((chart.minSpan ?? 1) - (hi - lo)) / 2, 0);
  lo -= extra; hi += extra;

  let px = (_: number) => 0;
  const py = (v: number) => pad.t + ((hi - v) / (hi - lo)) * (height - pad.t - pad.b);
  let current: number | null = null;

  function draw() {
    const width = host.clientWidth;
    px = (v) => pad.l + ((v - x0) / (x1 - x0 || 1)) * (width - pad.l - pad.r);
    svg.setAttribute("width", String(width));
    const grid = ticks(lo, hi, 4).map((v) =>
      `<line class="grid" x1="${pad.l}" x2="${width - pad.r}" y1="${py(v)}" y2="${py(v)}"/><text x="${pad.l - 8}" y="${py(v) + 4}" text-anchor="end">${chart.formatY(v)}</text>`);
    const across = ticks(x0, x1, Math.max(2, Math.floor(width / 130))).map((v) =>
      `<text x="${Math.min(Math.max(px(v), pad.l + 8), width - 24)}" y="${height - 6}" text-anchor="middle">${chart.formatX(v)}</text>`);
    const marks = chart.lines.map((line) => {
      if (line.dots) {
        return line.values.map((v, i) => (v === null ? "" : `<circle class="${line.className}" cx="${px(x[i]!)}" cy="${py(v)}" r="3"/>`)).join("");
      }
      let path = "", pen = false;
      line.values.forEach((v, i) => {
        if (v === null) return void (pen = false);
        path += `${pen ? "L" : "M"}${px(x[i]!).toFixed(1)} ${py(v).toFixed(1)}`;
        pen = true;
      });
      const whole = line.area && !line.values.includes(null);
      return (whole ? `<path class="${line.className} area" d="${path}L${px(x1)} ${height - pad.b}L${px(x0)} ${height - pad.b}Z"/>` : "") +
        `<path class="${line.className} line" d="${path}"/>`;
    });
    svg.innerHTML = grid.join("") + across.join("") + marks.join("") + `<g class="cursor"></g>`;
    show(current);
  }

  function show(index: number | null) {
    current = index;
    const cursor = svg.querySelector(".cursor");
    if (!cursor) return;
    tip.hidden = index === null;
    if (index === null) return void (cursor.innerHTML = "");
    const at = px(x[index]!);
    cursor.innerHTML = `<line x1="${at}" x2="${at}" y1="${pad.t}" y2="${height - pad.b}"/>` +
      chart.lines.map((l) => (l.values[index] == null ? "" : `<circle class="${l.className} ring" cx="${at}" cy="${py(l.values[index]!)}" r="5"/>`)).join("");
    tip.innerHTML = chart.readout(index);
    tip.style.left = `${Math.min(Math.max(at - tip.offsetWidth / 2, 0), host.clientWidth - tip.offsetWidth)}px`;
  }
  const hover = (index: number | null) => {
    show(index);
    chart.onHover?.(index);
  };

  svg.addEventListener("pointermove", (event) => {
    const target = x0 + ((event.offsetX - pad.l) / (host.clientWidth - pad.l - pad.r)) * (x1 - x0);
    hover(nearest(x, target));
  });
  svg.addEventListener("pointerleave", () => hover(null));
  svg.addEventListener("blur", () => hover(null));
  svg.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const jump = Math.max(1, Math.round(x.length / 60));
    hover(Math.min(Math.max((current ?? (step > 0 ? -jump : x.length)) + step * jump, 0), x.length - 1));
  });
  onResize(host, draw);
  return { show };
}

/** Index of the value closest to `target` in an ascending list. */
export function nearest(sorted: number[], target: number): number {
  let lo = 0, hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < target) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && target - sorted[lo - 1]! < sorted[lo]! - target ? lo - 1 : lo;
}

export interface Bar { label: string; value: number; readout: string; current?: boolean }
export function barChart(host: HTMLElement, bars: Bar[], label: string, unit: (v: number) => string) {
  const highest = Math.max(1, ...bars.map((b) => b.value));
  const step = niceStep(highest, 4);
  const max = Math.ceil(highest / step) * step;
  const top = ticks(0, max, 4);
  host.className = "bars";
  host.setAttribute("role", "group");
  host.setAttribute("aria-label", label);
  host.innerHTML =
    top.map((v) => `<i style="bottom:${(v / max) * 100}%"><span>${unit(v)}</span></i>`).join("") +
    bars.map((b) => `<button type="button" class="bar${b.current ? " now" : ""}" aria-label="${b.readout}">
      <b style="height:${(b.value / max) * 100}%"></b><span class="x">${b.label}</span><span class="pop">${b.readout}</span></button>`).join("");
}
