import { cleanTiff, readEps, readTiff } from "./tiff.js";
// Lægger priser og fotos i det private arkiv. Virker kun for en bruger, der er logget ind som admin.
const log = document.getElementById("log");
// Tekster står på dansk i T(…). På de andre sprog kommer oversættelserne med i siden.
const words = JSON.parse(document.getElementById("ordbog")?.textContent || "{}");
const T = (text, ...values) => (words[text] || text).replace(/\{(\d)\}/g, (_, i) => values[i]);
const say = (text, name) => { const li = document.createElement("li"); li.textContent = text; if (name) li.dataset.navn = name; log.append(li); return li; };

async function unzip(blob) {
  const buf = await blob.arrayBuffer(), v = new DataView(buf), files = [];
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(T("ZIP-filen kan ikke læses"));
  let p = v.getUint32(end + 16, true);
  for (let i = 0, n = v.getUint16(end + 10, true); i < n; i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith("/") || /(^|\/)(\.|__MACOSX)/.test(name)) continue;
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const raw = new Blob([new Uint8Array(buf, start, size)]);
    const data = method === 0 ? raw : await new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
    files.push(new File([data], name));
  }
  return files;
}

// Fjerner EXIF (blandt andet GPS) fra JPG uden at komprimere igen. Et roteret billede tegnes om, så det vender rigtigt.
async function cleanJpeg(file) {
  const buf = await file.arrayBuffer(), v = new DataView(buf), keep = [new Uint8Array(buf, 0, 2)];
  let p = 2, turned = false;
  while (p + 4 <= buf.byteLength && v.getUint8(p) === 0xff) {
    const marker = v.getUint8(p + 1);
    if (marker === 0xda) { keep.push(new Uint8Array(buf, p)); break; }
    const len = 2 + v.getUint16(p + 2);
    if (marker === 0xe1 && v.getUint32(p + 4) === 0x45786966) {
      const t = p + 10, le = v.getUint16(t) === 0x4949, dir = t + v.getUint32(t + 4, le);
      for (let i = 0, n = v.getUint16(dir, le); i < n; i++) if (v.getUint16(dir + 2 + i * 12, le) === 0x0112) turned = v.getUint16(dir + 10 + i * 12, le) > 1;
    }
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) keep.push(new Uint8Array(buf, p, len));
    p += len;
  }
  return turned ? null : new Blob(keep, { type: "image/jpeg" });
}

const jpeg = (image, w, h, quality) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(image, 0, 0, w, h);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error(T("billedet kan ikke læses")))), "image/jpeg", quality));
};
async function put(url, body) {
  const r = await fetch(url, { method: "PUT", body });
  if (!r.ok) { const { error } = await r.json().catch(() => ({})); throw new Error(error ? T(error) : T("Serveren svarede {0}", r.status)); }
}
const PHOTOS = /\.(jpe?g|png|webp|tiff?|eps)$/i;
const MAX = 500 * 1024 * 1024, PART = 50 * 1024 * 1024;
// Billedet til visning og filens egen størrelse. image er tom, når filen ikke kan vises, men godt kan gemmes.
async function picture(file, ext) {
  if (ext === "tif" || ext === "eps") {
    const r = await (ext === "tif" ? readTiff(file) : readEps(file)).catch((e) => { console.warn(file.name, e); if (/^ikke /.test(e.message)) throw new Error(T("billedet kan ikke læses")); return null; });
    // En EPS har ikke en fast opløsning, og billedet i den er kun en visning
    return r ? { image: r.c, w: ext === "eps" ? 0 : r.w, h: ext === "eps" ? 0 : r.h } : { image: null, w: 0, h: 0 };
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error(T("billedet kan ikke læses")); });
  return { image, w: image.width, h: image.height };
}
async function inParts(id, q, body, row) {
  const at = `/api/arkiv/samlet/${id}`, ask = async (url, options) => {
    // En del, der fejler, prøves igen
    for (let i = 0; ; i++) {
      const r = await fetch(url, options).catch(() => null), a = r && (await r.json().catch(() => ({})));
      if (r?.ok) return a;
      if (i === 2 || (r && r.status < 500)) throw new Error(a?.error ? T(a.error) : T("Serveren svarede {0}", r?.status || 0));
    }
  };
  const { upload } = await ask(`${at}?${q}`, { method: "POST" }), parts = [], n = Math.ceil(body.size / PART), key = `upload=${encodeURIComponent(upload)}`;
  try {
    for (let i = 0; i < n; i++) {
      if (row) row.textContent = T("{0}: {1} % lagt op", row.dataset.navn, Math.round((i / n) * 100));
      parts.push(await ask(`/api/arkiv/del/${id}?nr=${i + 1}&${key}`, { method: "PUT", body: body.slice(i * PART, (i + 1) * PART) }));
    }
    await ask(`${at}?${key}`, { method: "POST", body: JSON.stringify({ parts }) });
  } catch (e) { await fetch(`${at}?${key}`, { method: "POST", body: "{}" }).catch(() => {}); throw e; }
}
const slug = (s) => s.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "foto";

// product: fotoet lægges ved det produkt i fotoarkivet
async function photo(file, info, product, row) {
  const base = file.name.split("/").pop(), stem = base.replace(/\.\w+$/, "");
  let ext = base.split(".").pop().toLowerCase().replace("jpeg", "jpg"), body = file;
  ext = ext.replace("tiff", "tif");
  if (file.size > MAX) throw new Error(T("filen er større end 500 MB"));
  const { image, w, h } = await picture(file, ext);
  if (ext === "jpg") body = (await cleanJpeg(file)) || (await jpeg(image, image.width, image.height, 0.95));
  if (ext === "tif") body = await cleanTiff(file).catch((e) => { console.error(e); throw new Error(T("billedet kan ikke læses")); });
  const scale = image && Math.min(1, 700 / Math.max(image.width, image.height));
  const id = `${product ? `${product}-${slug(stem)}`.slice(0, 80).replace(/-+$/, "") : slug(stem)}.${ext}`;
  const q = new URLSearchParams({ navn: info?.navn || stem, gruppe: info?.gruppe || document.getElementById("gruppe")?.value.trim() || "Fotos", b: w, h });
  if (image) {
    await put(`/api/arkiv/lille/${id}`, await jpeg(image, Math.round(image.width * scale), Math.round(image.height * scale), 0.82));
    // Designværktøjet og hjemmesiden kan ikke læse TIFF, så de får en udgave i JPG
    if (ext === "tif") await put(`/api/arkiv/stor/${id}`, await jpeg(image, image.width, image.height, 0.93));
  } else q.set("blind", "1");
  await (body.size > PART ? inParts(id, q, body, row) : put(`/api/arkiv/foto/${id}?${q}`, body));
  return Boolean(image);
}

// Slipper man en fil på feltet, lægges den op med det samme
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => e.preventDefault());
for (const field of document.querySelectorAll("#webfoto, #storfoto, #filer")) {
  const zone = field.closest(".kort");
  let depth = 0;
  const light = (n) => { depth = n; zone.classList.toggle("over", n > 0); };
  zone.addEventListener("dragenter", () => light(depth + 1));
  zone.addEventListener("dragleave", () => light(Math.max(0, depth - 1)));
  zone.addEventListener("drop", (e) => {
    light(0);
    if (field.disabled || !e.dataTransfer.files.length) return;
    field.files = e.dataTransfer.files;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

// Produktsiden i fotoarkivet: fotoet på hjemmesiden og fotos i høj opløsning
const product = document.querySelector("script[data-vare]")?.dataset.vare;
const again = (code) => location.replace(location.pathname + (code ? `?svar=${code}` : ""));
async function work(run) {
  const controls = document.querySelectorAll("#webfoto, #storfoto, [data-brug]");
  controls.forEach((c) => { c.disabled = true; });
  window.optaget = true;
  log.textContent = "";
  await run();
  window.optaget = false;
  controls.forEach((c) => { c.disabled = false; if (c.type === "file") c.value = ""; });
}
const toWeb = (name, get, type = "") => work(async () => {
  const row = say(T("{0}: lægges op …", name));
  log.scrollIntoView({ block: "center" });
  try {
    const { image } = await picture(await get(), /\.tiff?$/i.test(name) && !/^image\/jpeg/.test(type) ? "tif" : "");
    if (!image) throw new Error(T("billedet kan ikke læses"));
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height)), w = Math.round(image.width * scale), h = Math.round(image.height * scale);
    await put(`/api/arkiv/vare/${product}?b=${w}&h=${h}`, await jpeg(image, w, h, 0.86));
    again("foto");
  } catch (e) { row.textContent = T("{0}: ikke lagt op, {1}", name, e.message); }
});
if (product) {
  document.getElementById("webfoto").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) toWeb(f.name, () => f); });
  for (const b of document.querySelectorAll("[data-brug]")) b.addEventListener("click", () => toWeb(b.dataset.brug, async () => {
    const r = await fetch(`/forhandler/foto/${/\.tif$/.test(b.dataset.brug) ? "stor/" : ""}${b.dataset.brug}`);
    if (!r.ok) throw new Error(T("Serveren svarede {0}", r.status));
    return r.blob();
  }, "image/jpeg"));
  document.getElementById("storfoto")?.addEventListener("change", (e) => work(async () => {
    let bad = 0, blind = 0;
    for (const f of [...e.target.files]) {
      const row = say(T("{0}: lægges op …", f.name), f.name);
      try {
        if (!PHOTOS.test(f.name)) throw new Error(T("filtypen kan ikke bruges"));
        if (!(await photo(f, null, product, row))) blind++;
        row.textContent = T("{0}: lagt op", f.name);
      } catch (err) { row.textContent = T("{0}: ikke lagt op, {1}", f.name, err.message); bad++; }
    }
    if (blind) say(T("En fil uden visning kan hentes i arkivet, men ikke bruges på hjemmesiden eller i designværktøjet."));
    else if (!bad) again();
  }));
}

// Oversættelsen tager nogle sekunder, så knappen viser, at der arbejdes
const forms = document.querySelectorAll("form[data-oversaet]");
for (const f of forms) f.addEventListener("submit", () => {
  const b = f.querySelector("button[type=submit]");
  b.dataset.tekst = b.textContent;
  b.textContent = T("Gemmer og oversætter …");
  b.disabled = true;
});
// Går man tilbage i browseren, skal knappen virke igen
window.addEventListener("pageshow", () => { for (const b of document.querySelectorAll("button[data-tekst]")) { b.textContent = b.dataset.tekst; b.disabled = false; } });

const input = document.getElementById("filer");
input?.addEventListener("change", async () => {
  input.disabled = true;
  window.optaget = true; // så man ikke bliver logget ud under en stor upload
  log.textContent = "";
  let ok = 0, bad = 0;
  const files = [];
  for (const f of input.files) {
    if (/\.zip$/i.test(f.name)) {
      try { files.push(...(await unzip(f))); } catch (e) { bad++; say(`${f.name}: ${e.message}`); }
    } else files.push(f);
  }
  // fotos.json i en ZIP-fil giver hvert foto navn og gruppe
  const listed = files.find((f) => /(^|\/)fotos\.json$/i.test(f.name));
  let info = {};
  if (listed) try { info = JSON.parse(await listed.text()); } catch { say(T("fotos.json kan ikke læses")); }
  for (const f of files) {
    if (f === listed) continue;
    const name = f.name.split("/").pop(), row = say(T("{0}: lægges op …", name), name);
    try {
      if (/\.json$/i.test(name)) await put("/api/arkiv/priser", f);
      else if (/\.pdf$/i.test(name)) await put("/api/arkiv/katalog", f);
      else if (PHOTOS.test(name)) await photo(f, info[name], null, row);
      else throw new Error(T("filtypen kan ikke bruges"));
      row.textContent = T("{0}: lagt op", name); ok++;
    } catch (e) { row.textContent = T("{0}: ikke lagt op, {1}", name, e.message); bad++; }
  }
  const sum = say(bad ? T("Færdig. {0} lagt op, {1} fejlede.", ok, bad) : T("Færdig. {0} filer er lagt op.", ok));
  sum.style.fontWeight = "600";
  window.optaget = false;
  input.disabled = false; input.value = "";
});
