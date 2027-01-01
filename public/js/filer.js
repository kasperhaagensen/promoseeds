// Lægger priser og fotos i det private arkiv. Virker kun for en bruger, der er logget ind som admin.
const log = document.getElementById("log");
// Tekster står på dansk i T(…). På de andre sprog kommer oversættelserne med i siden.
const words = JSON.parse(document.getElementById("ordbog")?.textContent || "{}");
const T = (text, ...values) => (words[text] || text).replace(/\{(\d)\}/g, (_, i) => values[i]);
const say = (text) => { const li = document.createElement("li"); li.textContent = text; log.append(li); return li; };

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
const slug = (s) => s.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "foto";

// product: fotoet lægges ved det produkt i fotoarkivet
async function photo(file, info, product) {
  const base = file.name.split("/").pop(), stem = base.replace(/\.\w+$/, "");
  let ext = base.split(".").pop().toLowerCase().replace("jpeg", "jpg"), body = file;
  const image = await createImageBitmap(file).catch(() => { throw new Error(T("billedet kan ikke læses")); });
  if (ext === "jpg") body = (await cleanJpeg(file)) || (await jpeg(image, image.width, image.height, 0.95));
  const scale = Math.min(1, 700 / Math.max(image.width, image.height));
  const small = await jpeg(image, Math.round(image.width * scale), Math.round(image.height * scale), 0.82);
  const id = `${product ? `${product}-${slug(stem)}`.slice(0, 80).replace(/-+$/, "") : slug(stem)}.${ext}`;
  const q = new URLSearchParams({ navn: info?.navn || stem, gruppe: info?.gruppe || document.getElementById("gruppe")?.value.trim() || "Fotos", b: image.width, h: image.height });
  await put(`/api/arkiv/lille/${id}`, small);
  await put(`/api/arkiv/foto/${id}?${q}`, body);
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
const toWeb = (name, get) => work(async () => {
  const row = say(T("{0}: lægges op …", name));
  log.scrollIntoView({ block: "center" });
  try {
    const image = await createImageBitmap(await get()).catch(() => { throw new Error(T("billedet kan ikke læses")); });
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height)), w = Math.round(image.width * scale), h = Math.round(image.height * scale);
    await put(`/api/arkiv/vare/${product}?b=${w}&h=${h}`, await jpeg(image, w, h, 0.86));
    again("foto");
  } catch (e) { row.textContent = T("{0}: ikke lagt op, {1}", name, e.message); }
});
if (product) {
  document.getElementById("webfoto").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) toWeb(f.name, () => f); });
  for (const b of document.querySelectorAll("[data-brug]")) b.addEventListener("click", () => toWeb(b.dataset.brug, async () => {
    const r = await fetch(`/forhandler/foto/${b.dataset.brug}`);
    if (!r.ok) throw new Error(T("Serveren svarede {0}", r.status));
    return r.blob();
  }));
  document.getElementById("storfoto")?.addEventListener("change", (e) => work(async () => {
    let bad = 0;
    for (const f of [...e.target.files]) {
      const row = say(T("{0}: lægges op …", f.name));
      try {
        if (!/\.(jpe?g|png|webp)$/i.test(f.name)) throw new Error(T("filtypen kan ikke bruges"));
        await photo(f, null, product);
        row.textContent = T("{0}: lagt op", f.name);
      } catch (err) { row.textContent = T("{0}: ikke lagt op, {1}", f.name, err.message); bad++; }
    }
    if (!bad) again();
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
    const name = f.name.split("/").pop(), row = say(T("{0}: lægges op …", name));
    try {
      if (/\.json$/i.test(name)) await put("/api/arkiv/priser", f);
      else if (/\.pdf$/i.test(name)) await put("/api/arkiv/katalog", f);
      else if (/\.(jpe?g|png|webp)$/i.test(name)) await photo(f, info[name]);
      else throw new Error(T("filtypen kan ikke bruges"));
      row.textContent = T("{0}: lagt op", name); ok++;
    } catch (e) { row.textContent = T("{0}: ikke lagt op, {1}", name, e.message); bad++; }
  }
  const sum = say(bad ? T("Færdig. {0} lagt op, {1} fejlede.", ok, bad) : T("Færdig. {0} filer er lagt op.", ok));
  sum.style.fontWeight = "600";
  window.optaget = false;
  input.disabled = false; input.value = "";
});
