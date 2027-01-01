// Læser TIFF i browseren, som ikke selv kan. Billedet læses i små stykker og skaleres ned undervejs, så store filer ikke fylder hukommelsen.
// EPS er PostScript og kan ikke tegnes, men mange EPS-filer har et lille TIFF-billede med, som kan vises.
import { readyColours, rgbaOf } from "./design-farve.js";

const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
const stop = (why) => { throw new Error(why); };
const bytes = async (file, at, n) => new Uint8Array(await file.slice(at, at + n).arrayBuffer());

// Den første side: felterne, og hvor de ligger i filen
async function directory(file) {
  const head = new DataView((await bytes(file, 0, 8)).buffer), le = head.getUint16(0) === 0x4949;
  if (!le && head.getUint16(0) !== 0x4d4d) stop("ikke TIFF");
  if (head.getUint16(2, le) !== 42) stop("BigTIFF");
  return entries(file, head.getUint32(4, le), le);
}
async function entries(file, at, le) {
  const n = new DataView((await bytes(file, at, 2)).buffer).getUint16(0, le), raw = await bytes(file, at, 2 + n * 12 + 4), v = new DataView(raw.buffer), tags = new Map();
  for (let i = 0; i < n; i++) {
    const p = 2 + i * 12, type = v.getUint16(p + 2, le), count = v.getUint32(p + 4, le), size = (SIZES[type] || 1) * count;
    tags.set(v.getUint16(p, le), { p, type, count, size, at: size <= 4 ? at + p + 8 : v.getUint32(p + 8, le) });
  }
  return { at, le, n, raw, tags };
}
async function values(file, d, tag, or) {
  const t = d.tags.get(tag);
  if (!t) return or;
  const v = new DataView((await bytes(file, t.at, t.size)).buffer), s = SIZES[t.type] || 1;
  return Array.from({ length: t.count }, (_, i) => (s === 1 ? v.getUint8(i) : s === 2 ? v.getUint16(i * 2, d.le) : v.getUint32(i * 4, d.le)));
}

function lzw(src, size) {
  const out = new Uint8Array(size), pos = new Uint32Array(4097), len = new Uint16Array(4097);
  let at = 0, bits = 0, have = 0, width = 9, next = 258, last = -1, lastAt = 0, lastLen = 0;
  for (let i = 0; i < src.length && at < size;) {
    while (have < width && i < src.length) { bits = ((bits << 8) | src[i++]) >>> 0; have += 8; if (have > 24) break; }
    while (have >= width && at < size) {
      const code = (bits >>> (have - width)) & ((1 << width) - 1);
      have -= width; bits &= (1 << have) - 1;
      if (code === 257) return out;
      if (code === 256) { width = 9; next = 258; last = -1; continue; }
      const start = at;
      if (code < 256) out[at++] = code;
      else {
        // Er koden ny, er den den forrige tekst og dens første tegn
        const from = code < next ? pos[code] : lastAt, n = code < next ? len[code] : lastLen + 1;
        for (let j = 0; j < n && at < size; j++) out[at++] = out[from + j];
      }
      if (last >= 0 && next < 4096) { pos[next] = lastAt; len[next] = lastLen + 1; next++; }
      last = code; lastAt = start; lastLen = at - start;
      width = next >= 2047 ? 12 : next >= 1023 ? 11 : next >= 511 ? 10 : 9;
    }
  }
  return out;
}
function packbits(src, size) {
  const out = new Uint8Array(size);
  for (let i = 0, at = 0; i < src.length && at < size;) {
    const n = (src[i++] << 24) >> 24;
    if (n >= 0) { out.set(src.subarray(i, i + Math.min(n + 1, size - at)), at); i += n + 1; at += n + 1; } else if (n > -128) { out.fill(src[i++], at, at + 1 - n); at += 1 - n; }
  }
  return out;
}
async function inflate(src, size) {
  const out = new Uint8Array(size), r = new Blob([src]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await r.read().catch((e) => { if (at >= size) return { done: true }; throw e; });
    if (done || at >= size) return out;
    out.set(value.subarray(0, size - at), at); at += value.length;
  }
}

// max: den længste side på det billede, der kommer ud. Svarer også med filens egen størrelse.
export async function readTiff(file, max = 3000) {
  const d = await directory(file), get = (tag, or) => values(file, d, tag, or), one = async (tag, or) => (await get(tag, [or]))[0];
  const w = await one(256), h = await one(257), kind = await one(259, 1), ink = await one(262, 1), n = await one(277, 1), planar = (await one(284, 1)) === 2, turn = await one(274, 1);
  const depths = await get(258, [1]), bits = depths[0], predictor = await one(317, 1), float = await one(339, 1), le = d.le;
  if (!w || !h || w * h > 1e9 || ![1, 4, 8, 16].includes(bits) || float > 2 || ![1, 2].includes(predictor) || ![0, 1, 2, 3, 5, 8].includes(ink) || ![1, 5, 8, 32946, 32773].includes(kind)) stop(`TIFF ${kind} ${ink} ${bits}`);
  const used = { 2: 3, 5: 4, 8: 3 }[ink] || 1;
  if (n < used) stop("farver");
  const tiled = d.tags.has(322), bw = tiled ? await one(322) : w, bh = tiled ? await one(323) : Math.min(h, await one(278, h));
  const at = await get(tiled ? 324 : 273), sizes = await get(tiled ? 325 : 279), across = Math.ceil(w / bw), down = Math.ceil(h / bh), per = planar ? 1 : n;
  const f = Math.min(1, max / Math.max(w, h)), W = Math.max(1, Math.round(w * f)), H = Math.max(1, Math.round(h * f)), sum = new Float32Array(W * H * used), cols = new Uint32Array(W), rows = new Uint32Array(H);
  const X = Uint32Array.from({ length: w }, (_, x) => Math.min(W - 1, Math.floor((x * W) / w))), Y = (y) => Math.min(H - 1, Math.floor((y * H) / h));
  for (const x of X) cols[x]++;
  for (let y = 0; y < h; y++) rows[Y(y)]++;
  const map = ink === 3 ? await get(320) : null, line = Math.ceil((bw * per * bits) / 8), wide = bits === 16 ? 2 : 1, low = wide === 2 && le ? 1 : 0;
  for (let i = 0; i < at.length; i++) {
    const plane = planar ? Math.floor(i / (across * down)) : 0, j = planar ? i % (across * down) : i, x0 = (j % across) * bw, y0 = Math.floor(j / across) * bh;
    if (plane >= used || y0 >= h) continue;
    const many = tiled ? bh : Math.min(bh, h - y0), size = line * many, src = await bytes(file, at[i], sizes[i]);
    const px = kind === 1 ? src : kind === 5 ? lzw(src, size) : kind === 32773 ? packbits(src, size) : await inflate(src, size);
    if (px.length < size) stop("afkortet");
    for (let y = 0; y < Math.min(many, h - y0); y++) {
      const row = y * line;
      if (predictor === 2 && bits >= 8) {
        if (wide === 1) for (let p = row + per; p < row + line; p++) px[p] += px[p - per];
        else for (let p = row + per * 2; p < row + line; p += 2) {
          const hi = low ? p + 1 : p, lo = low ? p : p + 1, v = (px[hi] << 8) + px[lo] + (px[hi - per * 2] << 8) + px[lo - per * 2];
          px[hi] = v >> 8; px[lo] = v;
        }
      }
      const to = Y(y0 + y) * W, end = Math.min(bw, w - x0);
      for (let x = 0; x < end; x++) {
        const t = (to + X[x0 + x]) * used;
        if (bits < 8) { const b = x * bits, v = (px[row + (b >> 3)] >> (8 - bits - (b & 7))) & ((1 << bits) - 1); sum[t] += v; }
        else if (planar) sum[t + plane] += px[row + x * wide + low];
        else for (let c = 0; c < used; c++) { let v = px[row + (x * per + c) * wide + low]; if (ink === 8 && c) v = (v << 24) >> 24; sum[t + c] += v; }
      }
    }
    if (i % 24 === 0) await new Promise((ok) => setTimeout(ok));
  }
  if (ink === 5) await readyColours();
  const out = new Uint8ClampedArray(W * H * 4), rgb = [0, 0, 0], top = (1 << bits) - 1;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const k = cols[x] * rows[y], s = i * used, o = i * 4;
    if (ink === 2) { out[o] = sum[s] / k; out[o + 1] = sum[s + 1] / k; out[o + 2] = sum[s + 2] / k; }
    else if (ink === 5) { rgbaOf(sum[s] / k / 255, sum[s + 1] / k / 255, sum[s + 2] / k / 255, sum[s + 3] / k / 255, rgb); out.set(rgb, o); }
    else if (ink === 8) { lab(sum[s] / k / 2.55, sum[s + 1] / k, sum[s + 2] / k, rgb); out.set(rgb, o); }
    else if (ink === 3) { const c = Math.round(sum[s] / k), m = 1 << bits; for (let q = 0; q < 3; q++) out[o + q] = map[c + q * m] >> 8; }
    else { let v = sum[s] / k / (bits < 8 ? top / 255 : 1); if (ink === 0) v = 255 - v; out[o] = out[o + 1] = out[o + 2] = v; }
    out[o + 3] = 255;
  }
  const space = ink === 2 ? await profile(file, d) : "";
  if (space === "adobe") for (let i = 0; i < out.length; i += 4) { adobe(out[i], out[i + 1], out[i + 2], rgb); out.set(rgb, i); }
  const c = document.createElement("canvas"), flat = { c, w, h };
  c.width = W; c.height = H;
  c.getContext("2d", { willReadFrequently: true }).putImageData(new ImageData(out, W, H, { colorSpace: space === "p3" ? "display-p3" : "srgb" }), 0, 0);
  const deg = { 3: 180, 6: 90, 8: 270 }[turn];
  if (!deg) return flat;
  const t = document.createElement("canvas"), side = deg !== 180, g = (t.width = side ? H : W, t.height = side ? W : H, t.getContext("2d", { willReadFrequently: true }));
  g.translate(t.width / 2, t.height / 2); g.rotate((deg * Math.PI) / 180); g.drawImage(c, -W / 2, -H / 2);
  return { c: t, w: side ? h : w, h: side ? w : h };
}
async function profile(file, d) {
  const t = d.tags.get(34675);
  if (!t) return "";
  const text = new TextDecoder("latin1").decode(await bytes(file, t.at, Math.min(t.size, 100000))).replaceAll("\0", "");
  return /Display P3/.test(text) ? "p3" : /Adobe RGB/.test(text) ? "adobe" : "";
}
const encode = (v) => 255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
function adobe(r, g, b, out) {
  const [R, G, B] = [r, g, b].map((v) => (v / 255) ** 2.2);
  out[0] = encode(1.3984 * R - 0.3984 * G); out[1] = encode(G); out[2] = encode(-0.0429 * G + 1.0429 * B);
}
function lab(L, a, b, out) {
  const fy = (L + 16) / 116, g = (t) => (t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 3 * (6 / 29) ** 2), x = 0.9642 * g(fy + a / 500), y = g(fy), z = 0.8249 * g(fy - b / 200);
  out[0] = encode(3.1339 * x - 1.6169 * y - 0.4906 * z); out[1] = encode(-0.9788 * x + 1.9161 * y + 0.0335 * z); out[2] = encode(0.0719 * x - 0.229 * y + 1.4052 * z);
}

// Det lille billede i en EPS-fil fra f.eks. Photoshop eller Illustrator, hvis der er et
export async function readEps(file) {
  const v = new DataView((await bytes(file, 0, 32)).buffer);
  if (v.byteLength < 32) stop("ikke EPS");
  if (v.getUint32(0) !== 0xc5d0d3c6) { if (v.getUint32(0) !== 0x25215053) stop("ikke EPS"); return null; }
  const at = v.getUint32(20, true), n = v.getUint32(24, true);
  return at && n ? readTiff(file.slice(at, at + n), 700).catch(() => null) : null;
}

// Fjerner EXIF, GPS, XMP og IPTC fra en TIFF. Selve billedet, farveprofilen og stier til fritlægning bliver ikke rørt.
export async function cleanTiff(file) {
  const d = await directory(file), { le, raw, n } = d, patches = [], gone = new Set([700, 33723, 34665, 34853]), wipe = (at, size) => patches.push([at, new Uint8Array(size)]);
  for (const tag of gone) {
    const t = d.tags.get(tag);
    if (!t) continue;
    if (tag > 34000) {
      const sub = await entries(file, new DataView(await file.slice(t.at, t.at + 4).arrayBuffer()).getUint32(0, le), le);
      for (const x of sub.tags.values()) if (x.size > 4) wipe(x.at, x.size);
      wipe(sub.at, 2 + sub.n * 12);
    } else if (t.size > 4) wipe(t.at, t.size);
  }
  const v = new DataView(raw.buffer), keep = [];
  // Photoshops egen blok har kopier af det samme
  const own = d.tags.get(34377);
  if (own && own.size > 4) {
    const b = await bytes(file, own.at, own.size), bv = new DataView(b.buffer), parts = [];
    let p = 0;
    while (p + 12 <= b.length && bv.getUint32(p) === 0x3842494d) {
      const name = 6 + ((b[p + 6] + 2) & ~1), size = bv.getUint32(p + name), end = p + name + 4 + size + (size & 1);
      if (![1028, 1058, 1059, 1060].includes(bv.getUint16(p + 4))) parts.push(b.slice(p, end));
      p = end;
    }
    if (p >= b.length - 1) {
      const out = new Uint8Array(own.size), size = parts.reduce((a, x) => a + x.length, 0);
      let at = 0;
      for (const x of parts) { if (at + x.length > out.length) break; out.set(x, at); at += x.length; }
      if (size > 4) { patches.push([own.at, out]); v.setUint32(own.p + 4, at, le); } else { wipe(own.at, own.size); gone.add(34377); }
    }
  }
  for (const [tag, t] of d.tags) if (!gone.has(tag)) keep.push(raw.slice(t.p, t.p + 12));
  const dir = new Uint8Array(raw.length), dv = new DataView(dir.buffer);
  dv.setUint16(0, keep.length, le);
  keep.forEach((x, i) => dir.set(x, 2 + i * 12));
  dir.set(raw.slice(2 + n * 12), 2 + keep.length * 12);
  patches.push([d.at, dir]);
  const out = [];
  let at = 0;
  for (const [p, b] of patches.sort((a, b) => a[0] - b[0])) { if (p < at) stop("overlap"); out.push(file.slice(at, p), b); at = p + b.length; }
  out.push(file.slice(at));
  return new Blob(out, { type: "image/tiff" });
}
