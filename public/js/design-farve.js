// CMYK-farver på skærmen. Tabellen er lavet med samme program som forhåndsvisningen, så farverne ser ens ud begge steder.
const G = 9;
let table;
export async function readyColours() { table ||= new Uint8Array(await (await fetch("/js/pdf/cmyk-skaerm.bin")).arrayBuffer()); }
// Farven som tre tal i out. c, m, y og k er fra 0 til 1.
const P = [0, 0, 0, 0], B = [0, 0, 0, 0];
export function rgbaOf(c, m, y, k, out) {
  P[0] = k * (G - 1); P[1] = c * (G - 1); P[2] = m * (G - 1); P[3] = y * (G - 1);
  for (let i = 0; i < 4; i++) B[i] = Math.min(G - 2, Math.floor(P[i]));
  out[0] = out[1] = out[2] = 0;
  for (let q = 0; q < 16; q++) {
    let f = 1, at = 0;
    for (let i = 0; i < 4; i++) { const up = (q >> i) & 1; f *= up ? P[i] - B[i] : 1 - P[i] + B[i]; at = at * G + B[i] + up; }
    if (f) for (let j = 0; j < 3; j++) out[j] += f * table[at * 3 + j];
  }
  return out;
}
export const rgbOf = (v) => `rgb(${rgbaOf(...v, [0, 0, 0]).map(Math.round)})`;
const HUES = [[0, 1, 1], [0, 0.7, 1], [0, 0.4, 1], [0, 0.1, 1], [0.35, 0, 1], [0.65, 0, 1], [1, 0, 1], [1, 0, 0.45], [1, 0, 0], [1, 0.65, 0], [0.75, 1, 0], [0.1, 1, 0.1]];
const two = (x) => Math.round(x * 100) / 100;
const CHART = [
  ...[0.12, 0.3, 0.6, 1].flatMap((t) => HUES.map((h) => [...h.map((x) => two(x * t)), 0])),
  ...[0.3, 0.6].flatMap((k) => HUES.map((h) => [...h, k])),
  ...[0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((k) => [0, 0, 0, k]),
];
const name = (v) => "CMYK".split("").map((l, i) => `${l} ${Math.round(v[i] * 100)}`).join(" ");
// Farveskema og fire felter. set viser en farve uden at melde den tilbage.
export function picker(host, label, change) {
  let now = [0, 0, 0, 0];
  const chart = document.createElement("div"), row = document.createElement("div"), sample = document.createElement("i"), note = document.createElement("p");
  chart.className = "farver"; chart.role = "group"; chart.ariaLabel = `${label}, farveskema`;
  row.className = "cmyk"; row.append(sample); note.className = "note"; note.role = "status";
  const show = () => {
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(CHART[i].every((x, j) => Math.abs(x - now[j]) < 0.005))));
    sample.style.background = rgbOf(now);
    fields.forEach((f, i) => { if (document.activeElement !== f) f.value = Math.round(now[i] * 100); });
    note.textContent = now.reduce((a, b) => a + b) > 3 ? "Det er meget farve på én gang og kan smitte af i tryk. Hold summen af C, M, Y og K under 300." : "";
  };
  const pick = (v) => { now = [...v]; show(); change([...v]); };
  const buttons = CHART.map((v) => {
    const b = document.createElement("button");
    b.type = "button"; b.style.background = rgbOf(v); b.title = b.ariaLabel = name(v);
    b.addEventListener("click", () => pick(v));
    return b;
  });
  const fields = [..."CMYK"].map((l, i) => {
    const box = document.createElement("label"), f = document.createElement("input");
    Object.assign(f, { type: "number", min: 0, max: 100, step: 1, inputMode: "numeric", ariaLabel: `${label}, ${l} i procent` });
    f.addEventListener("input", () => pick(now.map((x, j) => (j === i ? Math.min(100, Math.max(0, f.valueAsNumber || 0)) / 100 : x))));
    f.addEventListener("blur", show);
    box.append(l, f); row.append(box);
    return f;
  });
  chart.append(...buttons); host.append(chart, row, note); show();
  return { set: (v) => { now = [...(v || [0, 0, 0, 0])]; show(); } };
}
