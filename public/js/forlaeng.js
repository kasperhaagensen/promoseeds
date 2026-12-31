// Forlænger grafikken ud til trykkanten med AI. Den originale grafik ændres ikke: Billedet lægges kun uden for den.
import { T } from "./grafiktest.js";

const EDGE = 0.2; // mm, som billedet går ind under grafikken, så der ikke kommer en lys streg

// Det område på siden, hvor der er noget. Mål i mm på grafikken.
export function filled(src) {
  const { canvas: c, px } = src, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
  const row = (y) => { for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 200) return true; return false; };
  let top = 0, bottom = H - 1;
  while (top < H && !row(top)) top++;
  while (bottom > top && !row(bottom)) bottom--;
  const col = (x) => { for (let y = top; y <= bottom; y++) if (d[(y * W + x) * 4 + 3] > 200) return true; return false; };
  let left = 0, right = W - 1;
  while (left < W && !col(left)) left++;
  while (right > left && !col(right)) right--;
  return top >= H ? null : { x: left / px, y: top / px, w: (right - left + 1) / px, h: (bottom - top + 1) / px };
}

const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
// Hele området med originalen på plads og et spejlbillede af den i kanten
function scene(src, r, inner, w, h) {
  const c = sheet(w, h), g = c.getContext("2d", { willReadFrequently: true }), kx = w / r.w, ky = h / r.h;
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = "high";
  const x = (inner.x - r.x) * kx, y = (inner.y - r.y) * ky, iw = inner.w * kx, ih = inner.h * ky, p = src.px;
  // Bagest ligger grafikken lidt større, så samlingerne ikke bliver til hvide streger
  g.drawImage(src.canvas, inner.x * p, inner.y * p, inner.w * p, inner.h * p, x - 1.5, y - 1.5, iw + 3, ih + 3);
  for (const j of [-1, 1, 0]) for (const i of [-1, 1, 0]) {
    g.save();
    g.translate(x + (i === 0 ? 0 : i < 0 ? 0 : 2 * iw), y + (j === 0 ? 0 : j < 0 ? 0 : 2 * ih));
    g.scale(i ? -1 : 1, j ? -1 : 1);
    g.drawImage(src.canvas, inner.x * p, inner.y * p, inner.w * p, inner.h * p, 0, 0, iw, ih);
    g.restore();
  }
  return { c, g, x, y, iw, ih };
}

// r: området, der skal fyldes, i mm på grafikken. Returnerer det rå billede fra AI
export async function ask(src, r, inner) {
  const ratio = r.w / r.h, round = (v) => Math.max(256, Math.floor(v / 16) * 16);
  const w = round(Math.sqrt(1048576 * ratio)), h = round(Math.min(1920, 1048576 / w));
  // Modellen tager billeder under 512 x 512
  const k = 508 / Math.max(r.w, r.h), small = scene(src, r, inner, Math.round(r.w * k), Math.round(r.h * k)).c;
  const png = await new Promise((done) => small.toBlob(done, "image/png"));
  const res = await fetch(`/api/ai/forlaeng?b=${w}&h=${h}`, { method: "POST", headers: { "Content-Type": "image/png" }, body: png });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw Object.assign(new Error(T(e.error || "AI kunne ikke lave billedet lige nu. Prøv igen om lidt.")), { known: true, left: e.left });
  }
  return { raw: await createImageBitmap(await res.blob()), w, h, r, inner, left: Number(res.headers.get("X-Tilbage")) };
}

// Retter farven i kanten, så den passer til originalen, og gemmer billedet klar til visning og tryk
export function finish(src, e) {
  const { w, h, r, inner } = e, o = scene(src, r, inner, w, h), c = sheet(w, h), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(e.raw, 0, 0, w, h);
  const out = g.getImageData(0, 0, w, h), a = out.data, b = o.g.getImageData(0, 0, w, h).data;
  const x0 = Math.min(w - 1, Math.max(0, Math.ceil(o.x))), y0 = Math.min(h - 1, Math.max(0, Math.ceil(o.y))), x1 = Math.max(x0, Math.min(w - 1, Math.floor(o.x + o.iw) - 1)), y1 = Math.max(y0, Math.min(h - 1, Math.floor(o.y + o.ih) - 1));
  // Forskellen mellem originalen og AI's udgave langs hver kant, udjævnet langs kanten
  const line = (n, at, dx, dy) => {
    const sum = new Float64Array((n + 1) * 3);
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
      let v = 0;
      for (let k = 0; k < 4; k++) { const [x, y] = at(i), q = (Math.min(y1, Math.max(y0, y + k * dy)) * w + Math.min(x1, Math.max(x0, x + k * dx))) * 4 + j; v += b[q] - a[q]; }
      sum[(i + 1) * 3 + j] = sum[i * 3 + j] + v / 4;
    }
    return (i, j) => { const f = Math.max(0, i - 10), t = Math.min(n, i + 11); return (sum[t * 3 + j] - sum[f * 3 + j]) / (t - f); };
  };
  const nw = x1 - x0 + 1, nh = y1 - y0 + 1;
  const top = line(nw, (i) => [x0 + i, y0], 0, 1), bottom = line(nw, (i) => [x0 + i, y1], 0, -1), left = line(nh, (i) => [x0, y0 + i], 1, 0), right = line(nh, (i) => [x1, y0 + i], -1, 0);
  const res = new Uint8ClampedArray(a), reach = 0.12 * Math.max(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cx = Math.min(x1, Math.max(x0, x)), cy = Math.min(y1, Math.max(y0, y)), ex = Math.abs(x - cx), ey = Math.abs(y - cy);
    if (!ex && !ey) continue;
    const fade = Math.exp(-Math.hypot(ex, ey) / reach), q = (y * w + x) * 4, share = ex / (ex + ey);
    for (let j = 0; j < 3; j++) {
      const side = ex ? (x < x0 ? left : right)(cy - y0, j) : 0, end = ey ? (y < y0 ? top : bottom)(cx - x0, j) : 0;
      res[q + j] = a[q + j] + fade * (side * share + end * (1 - share));
    }
  }
  out.data.set(res);
  // Under kanten af originalen ligger originalen selv
  g.putImageData(out, 0, 0);
  g.drawImage(o.c, x0, y0, nw, nh, x0, y0, nw, nh);
  return Object.assign(e, { canvas: c });
}

// Hullet i midten, hvor originalen ligger alene
export const hole = ({ inner }) => ({ x: inner.x + EDGE, y: inner.y + EDGE, w: inner.w - 2 * EDGE, h: inner.h - 2 * EDGE });
