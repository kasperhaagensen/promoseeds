// Omregner farver, billeder og forløb i en PDF fra RGB (og Lab) til CMYK. Alt sker i browseren.
// Tabellen er FOGRA39 (bestrøget papir), relativ kolorimetrisk. Se scripts/lav-farvetabel.py.
import { load, tokens } from "./grafiktest.js";

const N = 33, ADOBE = 2.19921875;
const SRGB = [0.43607, 0.38515, 0.14307, 0.22249, 0.71687, 0.06061, 0.01392, 0.09708, 0.7141];
const inverse = ([a, b, c, d, e, f, g, h, i]) => { const t = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / t); };
const TO_ADOBE = inverse([0.60974, 0.20528, 0.14919, 0.31111, 0.62567, 0.06322, 0.01947, 0.06087, 0.74457]);
const times = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const srgbCurve = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

let table, grey, standard;
async function ready() {
  if (table) return;
  const r = await fetch("/js/pdf/rgb-fogra39.bin");
  if (!r.ok) throw new Error("rgb-fogra39.bin");
  const b = new Uint8Array(await r.arrayBuffer());
  grey = b.subarray(N ** 3 * 4);
  table = b.subarray(0, N ** 3 * 4);
  standard = bake((r, g, b) => times(SRGB, srgbCurve(r), srgbCurve(g), srgbCurve(b)));
}
// Slår op mellem punkterne i en tabel. Ind: 0-255. Ud: CMYK 0-255.
function sample(t, r, g, b, out, at) {
  const k = (N - 1) / 255, x = r * k, y = g * k, z = b * k, X = Math.min(N - 2, x | 0), Y = Math.min(N - 2, y | 0), Z = Math.min(N - 2, z | 0), dx = x - X, dy = y - Y, dz = z - Z;
  const i = ((X * N + Y) * N + Z) * 4, sx = N * N * 4, sy = N * 4;
  for (let c = 0; c < 4; c++) {
    const j = i + c;
    const a = (t[j] * (1 - dz) + t[j + 4] * dz) * (1 - dy) + (t[j + sy] * (1 - dz) + t[j + sy + 4] * dz) * dy;
    const e = (t[j + sx] * (1 - dz) + t[j + sx + 4] * dz) * (1 - dy) + (t[j + sx + sy] * (1 - dz) + t[j + sx + sy + 4] * dz) * dy;
    out[at + c] = a * (1 - dx) + e * dx;
  }
}
// Laver en tabel for ét farverum. xyz: fra 0-1 til XYZ (D50)
function bake(xyz) {
  const out = new Float32Array(N ** 3 * 4);
  let at = 0;
  for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++, at += 4) {
    const v = times(TO_ADOBE, ...xyz(r / (N - 1), g / (N - 1), b / (N - 1))).map((x) => (x > 0.998 ? 1 : Math.max(0, x)) ** (1 / ADOBE) * 255);
    sample(table, v[0], v[1], v[2], out, at);
  }
  return out;
}

// Læser farverne og kurverne i en ICC-profil. Kan den ikke læses, regnes der med sRGB.
function profile(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), text = (at) => String.fromCharCode(...b.subarray(at, at + 4)), fixed = (at) => d.getInt32(at) / 65536;
  if (text(16) !== "RGB " || text(20) !== "XYZ ") return null;
  const tags = {};
  for (let i = 0, n = d.getUint32(128); i < n; i++) tags[text(132 + i * 12)] = d.getUint32(136 + i * 12);
  if (["rXYZ", "gXYZ", "bXYZ", "rTRC", "gTRC", "bTRC"].some((k) => !tags[k])) return null;
  const col = ["rXYZ", "gXYZ", "bXYZ"].map((k) => [8, 12, 16].map((o) => fixed(tags[k] + o)));
  const m = [0, 1, 2].flatMap((i) => col.map((c) => c[i]));
  const curves = ["rTRC", "gTRC", "bTRC"].map((k) => {
    const at = tags[k];
    if (text(at) === "para") {
      const kind = d.getUint16(at + 8), [g, a = 1, bb = 0, c = 0, dd = 0, e = 0, f = 0] = Array.from({ length: [1, 3, 4, 5, 7][kind] }, (_, i) => fixed(at + 12 + i * 4));
      if (kind === 0) return (x) => x ** g;
      if (kind === 1) return (x) => (x >= -bb / a ? (a * x + bb) ** g : 0);
      if (kind === 2) return (x) => (x >= -bb / a ? (a * x + bb) ** g + c : c);
      return (x) => (x >= dd ? (a * x + bb) ** g + e : c * x + f);
    }
    const n = d.getUint32(at + 8);
    if (n === 0) return (x) => x;
    if (n === 1) { const g = d.getUint16(at + 12) / 256; return (x) => x ** g; }
    return (x) => { const p = x * (n - 1), i = Math.min(n - 2, p | 0), u = d.getUint16(at + 12 + i * 2), v = d.getUint16(at + 14 + i * 2); return (u + (v - u) * (p - i)) / 65535; };
  });
  return (r, g, b) => times(m, curves[0](r), curves[1](g), curves[2](b));
}

// Værktøj til ét dokument
function tools(L, doc) {
  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFRawStream, PDFStream, PDFString, PDFHexString, decodePDFRawStream } = L, ctx = doc.context;
  const look = (o) => ctx.lookup(o), key = (k) => PDFName.of(k);
  const dictOf = (o) => (o instanceof PDFDict ? o : o?.dict);
  const get = (o, k) => { const d = dictOf(look(o)); return d && look(d.get(key(k))); };
  const name = (o) => (o instanceof PDFName ? o.decodeText() : undefined);
  const nums = (o) => (o instanceof PDFArray ? o.asArray().map((x) => look(x)?.asNumber?.()) : undefined);
  const num = (o) => (o instanceof PDFNumber ? o.asNumber() : undefined);
  const list = (o) => (o instanceof PDFArray ? o.asArray().map(look) : o === undefined ? [] : [o]);
  const CMYK = key("DeviceCMYK"), baked = new Map();

  // Fjerner komprimeringen, indtil der kun er rå data eller et JPEG-billede tilbage
  function unpack(s) {
    let data = s instanceof PDFRawStream ? s.contents : s.getUnencodedContents();
    const filters = s instanceof PDFRawStream ? list(get(s, "Filter") ?? get(s, "F")).map(name) : [], parms = list(get(s, "DecodeParms") ?? get(s, "DP"));
    for (let i = 0; i < filters.length; i++) {
      if (/^(DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode)$/.test(filters[i])) return { data, kind: filters[i] };
      const d = ctx.obj({ Filter: filters[i] });
      if (parms[i] instanceof PDFDict) d.set(key("DecodeParms"), parms[i]);
      data = decodePDFRawStream(PDFRawStream.of(d, data)).decode();
      if (parms[i] instanceof PDFDict) data = unpredict(data, parms[i]);
    }
    return { data };
  }
  function unpredict(b, p) {
    const kind = num(get(p, "Predictor")) || 1;
    if (kind < 2) return b;
    const colours = num(get(p, "Colors")) || 1, bits = num(get(p, "BitsPerComponent")) || 8, step = Math.max(1, (colours * bits) >> 3), row = Math.ceil(((num(get(p, "Columns")) || 1) * colours * bits) / 8);
    if (kind === 2) {
      if (bits !== 8) throw new Error("predictor");
      const out = b.slice();
      for (let y = 0; y < out.length; y += row) for (let x = y + step; x < Math.min(out.length, y + row); x++) out[x] += out[x - step];
      return out;
    }
    const rows = Math.ceil(b.length / (row + 1)), out = new Uint8Array(rows * row);
    for (let y = 0; y < rows; y++) {
      const f = b[y * (row + 1)], from = y * (row + 1) + 1, to = y * row;
      for (let x = 0; x < row; x++) {
        const a = x >= step ? out[to + x - step] : 0, up = y ? out[to + x - row] : 0, c = y && x >= step ? out[to + x - row - step] : 0;
        let add = 0;
        if (f === 1) add = a; else if (f === 2) add = up; else if (f === 3) add = (a + up) >> 1;
        else if (f === 4) { const q = a + up - c, pa = Math.abs(q - a), pb = Math.abs(q - up), pc = Math.abs(q - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
        out[to + x] = b[from + x] + add;
      }
    }
    return out;
  }
  const bytes = (o) => (o instanceof PDFStream ? unpack(o).data : o instanceof PDFString || o instanceof PDFHexString ? o.asBytes() : new Uint8Array());

  // Er farverummet RGB eller Lab? table: opslag for billeder. to: enkelte farver.
  function rgb(o, res, depth = 0) {
    o = look(o);
    if (!o || depth > 6) return null;
    if (o instanceof PDFName) {
      const n = name(o);
      if (/^(DeviceRGB|RGB|CalRGB)$/.test(n)) return { n: 3, table: standard, to: (v) => flat(standard, v), max: [[0, 1], [0, 1], [0, 1]] };
      const own = get(res, "ColorSpace") && get(get(res, "ColorSpace"), n);
      return own && !/^Device|^Pattern$/.test(n) ? rgb(own, res, depth + 1) : null;
    }
    if (!(o instanceof PDFArray)) return null;
    const n = name(look(o.get(0)));
    if (n === "CalRGB" || n === "DeviceRGB") return rgb(key("DeviceRGB"));
    if (n === "ICCBased") {
      const s = look(o.get(1));
      if (num(get(s, "N")) !== 3) return null;
      if (!baked.has(s)) { let p = null; try { p = profile(bytes(s)); } catch { /* sRGB */ } baked.set(s, p ? bake(p) : standard); }
      const t = baked.get(s);
      return { n: 3, table: t, to: (v) => flat(t, v), max: [[0, 1], [0, 1], [0, 1]] };
    }
    if (n === "Lab") {
      const range = nums(get(o.get(1), "Range")) || [-100, 100, -100, 100], max = [[0, 100], range.slice(0, 2), range.slice(2, 4)];
      const f = (t) => (t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 3 * (6 / 29) ** 2);
      if (!baked.has(o)) baked.set(o, bake((l, a, b) => { const y = (l * 100 + 16) / 116; return [0.9642 * f(y + (max[1][0] + a * (max[1][1] - max[1][0])) / 500), f(y), 0.8249 * f(y - (max[2][0] + b * (max[2][1] - max[2][0])) / 200)]; }));
      const t = baked.get(o);
      return { n: 3, lab: true, table: t, max, to: (v) => { const out = []; sample(t, ...v.map((x, i) => Math.min(255, Math.max(0, ((x - max[i][0]) / (max[i][1] - max[i][0])) * 255))), out, 0); return out.map((x) => x / 255); } };
    }
    if (n === "Indexed" || n === "I") {
      const base = rgb(o.get(1), res, depth + 1);
      if (!base) return null;
      const raw = bytes(look(o.get(3))), hi = num(look(o.get(2))), out = new Uint8Array((hi + 1) * 4), v = [];
      for (let i = 0; i <= hi; i++) { sample(base.table, raw[i * 3] || 0, raw[i * 3 + 1] || 0, raw[i * 3 + 2] || 0, v, 0); out.set(v.map(Math.round), i * 4); }
      return { n: 1, indexed: ctx.obj(["Indexed", "DeviceCMYK", hi, PDFHexString.of([...out].map((x) => x.toString(16).padStart(2, "0")).join(""))]), to: ([i]) => [0, 1, 2, 3].map((c) => out[Math.min(hi, Math.max(0, Math.round(i))) * 4 + c] / 255) };
    }
    return null;
  }
  return { ctx, look, key, dictOf, get, name, nums, num, list, CMYK, unpack, bytes, rgb };
}
// Grå og sort bliver ren sort farve. Den mørke 35/31/32 er det, 100% sort plejer at blive til i RGB.
const neutral = (v) => Math.max(...v) - Math.min(...v) < 0.006 || (Math.max(...v) < 0.16 && Math.max(...v) - Math.min(...v) < 0.03);
function flat(t, v) {
  v = v.map((x) => Math.min(1, Math.max(0, x)));
  if (neutral(v)) { const m = (v[0] + v[1] + v[2]) / 3; return [0, 0, 0, m < 0.145 ? 1 : grey[Math.round(m * 255)] / 255]; }
  const out = [];
  sample(t, v[0] * 255, v[1] * 255, v[2] * 255, out, 0);
  return out.map((x) => x / 255);
}

// Én farve fra pipetten
export async function oneColour(L, { doc, cs, v }) { await ready(); return (tools(L, doc).rgb(cs || L.PDFName.of("DeviceRGB")))?.to(v); }
export async function screenColour(rgb) { await ready(); return flat(standard, rgb.map((x) => x / 255)); }

// Et billede fra skærmen som CMYK, klar til PDF'en (komprimeret, med forskellen fra punktet til venstre). own: anden tabel end FOGRA39. pure: grå og sort bliver ren sort farve
export async function pixelsToCmyk(canvas, own, pure) {
  await ready();
  const { width: w, height: h } = canvas, px = canvas.getContext("2d").getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4), v = [0, 0, 0, 0];
  for (let i = 0; i < out.length; i += 4) {
    const hi = Math.max(px[i], px[i + 1], px[i + 2]), lo = Math.min(px[i], px[i + 1], px[i + 2]);
    if (pure && (hi - lo < 9 || (hi < 41 && hi - lo < 14))) { const m = (px[i] + px[i + 1] + px[i + 2]) / 3; out[i + 3] = m < 37 ? 255 : grey[Math.round(m)]; continue; }
    sample(own || standard, px[i], px[i + 1], px[i + 2], v, 0); for (let j = 0; j < 4; j++) out[i + j] = v[j] + 0.5;
  }
  return pack(differ(out, w, h));
}
// Forskellen fra punktet til venstre fylder mindre end selve tallene (Predictor 2)
function differ(out, w, h) {
  for (let y = 0; y < h; y++) for (let x = (y + 1) * w * 4 - 1, stop = y * w * 4 + 4; x >= stop; x--) out[x] -= out[x - 4];
  return out;
}

const pack = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());

// Laver en ny fil i CMYK. left: antal dele, som ikke kunne omregnes
export async function toCmykFile(file) {
  await ready();
  const { doc, pdflib: L } = await load(file), t = tools(L, doc), { ctx, look, key, dictOf, get, name, nums, num, list, CMYK, unpack, bytes, rgb } = t;
  const { PDFName, PDFArray, PDFDict, PDFStream, PDFRawStream } = L;
  const seen = new Set(), images = [];
  let left = 0;
  const once = (o) => o && !seen.has(o) && Boolean(seen.add(o));
  const show = (v) => v.map((x) => Number(x.toFixed(3))).join(" ");

  function content(data, res) {
    const out = [], stack = [];
    let from = 0, args = [], g = { f: null, s: null };
    const cut = (start, end, text) => { out.push(data.subarray(from, start), new TextEncoder().encode(text)); from = end; };
    for (const k of tokens(data)) {
      if (k.t !== "op") { args.push(k); continue; }
      const start = args[0]?.s, n = args.filter((a) => a.t === "num").map((a) => a.v), nm = args.filter((a) => a.t === "name").at(-1)?.v, low = k.v === k.v.toLowerCase(), side = low ? "f" : "s";
      if (k.v === "q") stack.push({ ...g });
      else if (k.v === "Q") g = stack.pop() || g;
      else if (/^(k|g)$/i.test(k.v)) g[side] = null;
      else if (/^rg$/i.test(k.v) && n.length >= 3) { g[side] = null; cut(start, k.e, `${show(rgb(key("DeviceRGB")).to(n.slice(-3)))} ${low ? "k" : "K"}`); }
      else if (/^cs$/i.test(k.v)) {
        g[side] = rgb(key(nm || ""), res);
        if (g[side]) cut(start, k.e, `/DeviceCMYK ${k.v}`);
        else {
          // Mønster, der får sin farve udefra
          const own = get(get(res, "ColorSpace"), nm || "");
          if (own instanceof PDFArray && name(look(own.get(0))) === "Pattern" && own.size() > 1) {
            const c = rgb(own.get(1), res) || own.cmyk;
            if (c) { own.cmyk = c; own.set(1, CMYK); g[side] = c; }
          }
        }
      } else if (/^scn?$/i.test(k.v) && g[side] && n.length >= g[side].n) cut(start, k.e, `${show(g[side].to(n))}${nm ? ` /${nm.replace(/[^A-Za-z0-9_.-]/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, "0")}`)}` : ""} ${k.v}`);
      else if (k.v === "ID") args.forEach((a, i) => { if (a.t === "name" && /^(CS|ColorSpace)$/.test(a.v) && args[i + 1]?.t === "name" && rgb(key(args[i + 1].v), res)) left++; });
      args = [];
    }
    out.push(data.subarray(from));
    const all = new Uint8Array(out.reduce((s, x) => s + x.length, 0));
    let at = 0;
    for (const x of out) { all.set(x, at); at += x.length; }
    return all;
  }
  const put = (s, data) => { const f = ctx.flateStream(data); s.contents = f.contents; s.dict.set(key("Filter"), key("FlateDecode")); s.dict.delete(key("DecodeParms")); };
  const group = (d) => { const g = get(d, "Group"); if (g && rgb(get(g, "CS"))) g.set(key("CS"), CMYK); };

  function form(s, res) {
    if (!once(s)) return;
    const own = get(s, "Resources") || res;
    if (s instanceof PDFRawStream) put(s, content(unpack(s).data, own));
    group(s.dict);
    resources(own);
  }
  function resources(res) {
    if (!once(res)) return;
    const each = (k, f) => { const d = get(res, k); if (d instanceof PDFDict) for (const [n, o] of d.entries()) { const v = look(o); if (v) f(v, n, d); } };
    each("XObject", (x) => { const kind = name(get(x, "Subtype")); if (kind === "Form") form(x, res); else if (kind === "Image" && once(x)) images.push([x, res]); });
    each("Pattern", (p) => { if (num(get(p, "PatternType")) === 1) form(p, res); else if (once(p)) shading(get(p, "Shading"), res); });
    each("Shading", (s) => shading(s, res));
    each("Font", (f) => { if (name(get(f, "Subtype")) !== "Type3") return; const own = get(f, "Resources") || res; if (once(f)) for (const [, o] of get(f, "CharProcs")?.entries() || []) form(look(o), own); });
    get(res, "ColorSpace")?.delete?.(key("DefaultRGB"));
  }

  // Funktioner, som farveforløb er lavet af
  function fn(o) {
    o = look(o);
    if (o instanceof PDFArray) { const all = o.asArray().map(fn); return all.every(Boolean) ? (x) => all.flatMap((f) => f(x)) : null; }
    const kind = num(get(o, "FunctionType")), dom = nums(get(o, "Domain")) || [0, 1], clamp = (x) => Math.min(dom[1], Math.max(dom[0], x));
    if (kind === 2) { const a = nums(get(o, "C0")) || [0], b = nums(get(o, "C1")) || [1], e = num(get(o, "N")); return (x) => a.map((v, i) => v + clamp(x) ** e * (b[i] - v)); }
    if (kind === 3) {
      const all = list(get(o, "Functions")).map(fn), ends = nums(get(o, "Bounds")), enc = nums(get(o, "Encode"));
      if (!all.every(Boolean)) return null;
      return (x) => { x = clamp(x); let i = 0; while (i < ends.length && x >= ends[i]) i++; const a = i ? ends[i - 1] : dom[0], b = i < ends.length ? ends[i] : dom[1]; return all[i](enc[2 * i] + (b > a ? (x - a) / (b - a) : 0) * (enc[2 * i + 1] - enc[2 * i])); };
    }
    if (kind === 0 && nums(get(o, "Size")).length === 1) {
      const n = nums(get(o, "Size"))[0], bits = num(get(o, "BitsPerSample")), range = nums(get(o, "Range")), dec = nums(get(o, "Decode")) || range, enc = nums(get(o, "Encode")) || [0, n - 1], m = range.length / 2, read = reader(bytes(o)), top = 2 ** bits - 1, all = Array.from({ length: n * m }, () => read(bits) / top);
      return (x) => { const p = Math.min(n - 1, Math.max(0, enc[0] + ((clamp(x) - dom[0]) / (dom[1] - dom[0])) * (enc[1] - enc[0]))), i = Math.min(Math.max(0, n - 2), Math.floor(p)); return Array.from({ length: m }, (_, c) => { const a = all[i * m + c], b = all[Math.min(n - 1, i + 1) * m + c]; return dec[2 * c] + (a + (b - a) * (p - i)) * (dec[2 * c + 1] - dec[2 * c]); }); };
    }
    return null;
  }
  function reader(b) {
    let at = 0;
    const read = (bits) => { let v = 0; for (let i = 0; i < bits; i++, at++) v = v * 2 + (((b[at >> 3] || 0) >> (7 - (at & 7))) & 1); return v; };
    read.done = () => at >> 3 >= b.length; read.align = () => { at = Math.ceil(at / 8) * 8; };
    return read;
  }
  function shading(s, res) {
    s = look(s);
    const d = dictOf(s), c = d && rgb(d.get(key("ColorSpace")), res);
    if (!c || !once(s)) return;
    const back = nums(get(d, "Background")), kind = num(get(d, "ShadingType")), f = get(d, "Function");
    if (f && kind !== 1) {
      const run = fn(f);
      if (!run) { left++; return; }
      const dec = nums(get(d, "Decode")), dom = kind > 3 ? dec.slice(4, 6) : nums(get(d, "Domain")) || [0, 1];
      const cols = Array.from({ length: 256 }, (_, i) => run(dom[0] + (i / 255) * (dom[1] - dom[0])));
      // Et gråt forløb bliver i ren sort. Ellers bruges tabellen hele vejen, så der ikke kommer spring.
      const all = !c.lab && cols.every(neutral) ? (v) => [0, 0, 0, grey[Math.round(Math.min(1, Math.max(0, v[1])) * 255)] / 255] : !c.lab && !c.indexed ? (v) => { const o = []; sample(c.table, ...v.map((x) => Math.min(255, Math.max(0, x * 255))), o, 0); return o.map((x) => x / 255); } : c.to;
      const data = new Uint8Array(1024);
      cols.forEach((v, i) => data.set(all(v).map((x) => Math.round(x * 255)), i * 4));
      d.set(key("Function"), ctx.register(ctx.flateStream(data, { FunctionType: 0, Domain: dom, Range: [0, 1, 0, 1, 0, 1, 0, 1], Size: [256], BitsPerSample: 8 })));
    } else if (kind >= 4 && s instanceof PDFStream) mesh(s, d, c, kind);
    else { left++; return; }
    d.set(key("ColorSpace"), CMYK);
    if (back) d.set(key("Background"), ctx.obj(c.to(back)));
  }
  // Net af farver (frie forløb): punkterne kopieres, og farven i hvert hjørne omregnes til fire tal
  function mesh(s, d, c, kind) {
    const pos = num(get(d, "BitsPerCoordinate")), col = num(get(d, "BitsPerComponent")), flag = kind === 5 ? 0 : num(get(d, "BitsPerFlag")), dec = nums(get(d, "Decode")), read = reader(bytes(s)), out = [];
    let hold = 0, held = 0;
    const write = (v, bits) => { for (let i = bits - 1; i >= 0; i--) { hold = hold * 2 + (Math.floor(v / 2 ** i) % 2); if (++held === 8) { out.push(hold); hold = held = 0; } } };
    const align = () => { read.align(); if (held) write(0, 8 - held); };
    const colour = () => { const v = Array.from({ length: c.n }, (_, i) => dec[4 + 2 * i] + (read(col) / (2 ** col - 1)) * (dec[5 + 2 * i] - dec[4 + 2 * i])); c.to(v).forEach((x) => write(Math.round(x * 255), 8)); };
    while (!read.done()) {
      const f = flag ? read(flag) : 0;
      if (flag) write(f, flag);
      const points = kind < 6 ? 1 : (kind === 6 ? 12 : 16) - (f & 3 ? 4 : 0), colours = kind < 6 ? 1 : f & 3 ? 2 : 4;
      for (let i = 0; i < points * 2; i++) write(read(pos), pos);
      for (let i = 0; i < colours; i++) colour();
      align();
    }
    put(s, new Uint8Array(out));
    d.set(key("BitsPerComponent"), ctx.obj(8));
    d.set(key("Decode"), ctx.obj([...dec.slice(0, 4), 0, 1, 0, 1, 0, 1, 0, 1]));
  }

  async function picture(s, res) {
    const d = s.dict;
    if (String(get(d, "ImageMask")) === "true") return;
    const cs = d.get(key("ColorSpace")), c = cs && rgb(cs, res);
    if (!cs) { if (list(get(d, "Filter")).map(name).includes("JPXDecode")) left++; return; }
    if (!c) return;
    if (c.indexed) { d.set(key("ColorSpace"), c.indexed); return; }
    const w = num(get(d, "Width")), h = num(get(d, "Height")), { data, kind } = unpack(s), decode = nums(get(d, "Decode")), mask = get(d, "Mask");
    let px, step = 3, bits = num(get(d, "BitsPerComponent")) || 8;
    if (kind === "DCTDecode") { px = await jpeg(data, w, h); step = 4; bits = 8; } else if (kind) { left++; return; } else if (bits === 8) px = data;
    else {
      // 16, 4, 2 eller 1 bit pr. farve
      px = new Uint8Array(w * h * 3);
      const read = reader(data);
      for (let y = 0, i = 0; y < h; y++) { for (let x = 0; x < w * 3; x++) px[i++] = bits === 16 ? (read(8) * 256 + read(8)) / 257 : (read(bits) / (2 ** bits - 1)) * 255; read.align(); }
    }
    const curve = [0, 1, 2].map((i) => { const [lo, hi] = c.max[i], a = decode ? decode[2 * i] : lo, b = decode ? decode[2 * i + 1] : hi; return Float32Array.from({ length: 256 }, (_, v) => Math.min(255, Math.max(0, ((a + (v / 255) * (b - a) - lo) / (hi - lo)) * 255))); });
    const out = new Uint8Array(w * h * 4), v = [0, 0, 0, 0];
    let last = -1;
    for (let i = 0, p = 0, o = 0; i < w * h; i++, p += step, o += 4) {
      const r = px[p], g = px[p + 1], b = px[p + 2], id = (r << 16) | (g << 8) | b;
      if (id !== last) { sample(c.table, curve[0][r], curve[1][g], curve[2][b], v, 0); last = id; }
      for (let j = 0; j < 4; j++) out[o + j] = v[j] + 0.5;
    }
    // Er én farve gjort gennemsigtig, laves den om til en maske, før tallene ændres
    if (mask instanceof PDFArray) {
      const m = nums(mask).map((x) => (bits === 8 ? x : (x / (2 ** bits - 1)) * 255)), a = new Uint8Array(w * h);
      for (let i = 0, p = 0; i < a.length; i++, p += step) a[i] = [0, 1, 2].every((j) => px[p + j] >= m[2 * j] - 0.5 && px[p + j] <= m[2 * j + 1] + 0.5) ? 0 : 255;
      d.delete(key("Mask"));
      d.set(key("SMask"), ctx.register(ctx.flateStream(a, { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceGray", BitsPerComponent: 8 })));
    }
    s.contents = await pack(differ(out, w, h));
    d.set(key("Filter"), key("FlateDecode"));
    d.set(key("DecodeParms"), ctx.obj({ Predictor: 2, Colors: 4, BitsPerComponent: 8, Columns: w }));
    d.set(key("ColorSpace"), CMYK);
    d.set(key("BitsPerComponent"), ctx.obj(8));
    d.delete(key("Decode"));
    const soft = get(d, "SMask"), matte = nums(get(soft, "Matte"));
    if (matte) soft.dict.set(key("Matte"), ctx.obj(c.to(matte)));
  }

  for (const p of doc.getPages()) {
    const res = p.node.Resources(), parts = list(p.node.Contents()).filter((x) => x instanceof PDFStream).map((x) => unpack(x).data), all = new Uint8Array(parts.reduce((s, x) => s + x.length + 1, 0));
    let at = 0;
    for (const x of parts) { all.set(x, at); at += x.length; all[at++] = 10; }
    p.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(content(all, res))));
    group(p.node);
    resources(res);
  }
  for (const [s, res] of images) {
    try { await picture(s, res); } catch (e) { console.error(e); left++; }
    await new Promise((r) => setTimeout(r));
  }
  doc.catalog.set(key("OutputIntents"), ctx.obj([{ Type: "OutputIntent", S: "GTS_PDFX", OutputConditionIdentifier: L.PDFString.of("FOGRA39"), RegistryName: L.PDFString.of("http://www.color.org"), Info: L.PDFString.of("ISO 12647-2:2004, FOGRA39") }]));
  return { file: new File([await doc.save()], file.name, { type: "application/pdf" }), left };
}

// Browseren læser JPEG. Profil og drejning i filen fjernes først, for i en PDF gælder kun det, PDF'en selv siger.
async function jpeg(b, w, h) {
  const keep = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length && b[i] === 255 && b[i + 1] !== 218) { const n = 2 + b[i + 2] * 256 + b[i + 3]; if (b[i + 1] !== 225 && b[i + 1] !== 226) keep.push(b.subarray(i, i + n)); i += n; }
  keep.push(b.subarray(i));
  const bmp = await createImageBitmap(new Blob(keep, { type: "image/jpeg" }), { colorSpaceConversion: "none" });
  if (bmp.width !== w || bmp.height !== h) throw new Error("jpeg");
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return g.getImageData(0, 0, w, h).data;
}
