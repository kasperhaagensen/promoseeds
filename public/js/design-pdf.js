// Laver trykfilen til et design: hele arket i CMYK med klippehjørner. Mål er i mm fra arkets øverste venstre hjørne.
import { MM, SHEETS, load, mul } from "./grafiktest.js";
import { pixelsToCmyk } from "./rgb-cmyk.js";
import { BLEED, TO_EDGE, WHITE, LINE_PT, area, backMark, boxShape, boxSize, cut, ground, layout, lineAt, lineText } from "./design-side.js";

const MARGIN = 12, chain = (...m) => m.reduce(mul), n = (v) => Number(v.toFixed(5));
const spin = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };

// Farverne under de gennemsigtige steder fyldes ud fra naboerne, så der ikke kommer en mørk kant rundt om billedet
function solid(canvas) {
  const out = new OffscreenCanvas(canvas.width, canvas.height), g = out.getContext("2d", { willReadFrequently: true });
  const small = new OffscreenCanvas(Math.max(1, canvas.width >> 3), Math.max(1, canvas.height >> 3));
  small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
  g.drawImage(canvas, 0, 0);
  g.globalCompositeOperation = "destination-over";
  for (let i = 0; i < 12; i++) g.drawImage(small, 0, 0, out.width, out.height);
  return out;
}

export async function build({ id, data, images, dark }) {
  const L = await import("/js/pdf/pdf-lib.esm.min.js"), { default: fontkit } = await import("/js/pdf/fontkit.min.mjs");
  const { PDFDocument, PDFName, PDFRawStream } = L, out = await PDFDocument.create(), ctx = out.context, s = SHEETS[data.size], half = s.h / 2;
  const page = out.addPage([(s.w + 2 * MARGIN) * MM, (s.h + 2 * MARGIN) * MM]), P = [MM, 0, 0, -MM, MARGIN * MM, (MARGIN + s.h) * MM];
  const res = { XObject: {}, ColorSpace: {}, ExtGState: { O: { Type: "ExtGState", OP: true, op: true, OPM: 1 }, K: { Type: "ExtGState", OP: false, op: false, OPM: 0 } } }, made = new Map();
  const cm = (m) => `${m.map(n).join(" ")} cm`, box = ([x, y, w, h]) => `${n(x)} ${n(y)} ${n(w)} ${n(h)} re`, ink = (v) => `${v.map(n).join(" ")} k`;
  let body = "";
  const picture = async (o) => {
    const img = images.get(o.a), [l, t, r, b] = cut(o), sw = (r - l) * img.width, sh = (b - t) * img.height, k = Math.min(1, ((o.w / 25.4) * 450) / sw), key = `${o.a} ${k.toFixed(3)} ${Boolean(o.k)} ${cut(o)}`;
    if (made.has(key)) return made.get(key);
    const c = new OffscreenCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k))), g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high"; g.drawImage(img, l * img.width, t * img.height, sw, sh, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data, alpha = new Uint8Array(c.width * c.height);
    let clear = false;
    for (let i = 0; i < alpha.length; i++) { alpha[i] = px[i * 4 + 3]; clear ||= alpha[i] < 255; }
    const d = await pixelsToCmyk(clear ? solid(c) : c, null, o.k), name = `B${made.size + 1}`, size = { Type: "XObject", Subtype: "Image", Width: c.width, Height: c.height, BitsPerComponent: 8 };
    const mask = clear && { SMask: ctx.register(ctx.flateStream(alpha, { ...size, ColorSpace: "DeviceGray" })) };
    res.XObject[name] = ctx.register(PDFRawStream.of(ctx.obj({ ...size, ColorSpace: "DeviceCMYK", Filter: "FlateDecode", DecodeParms: { Predictor: 2, Colors: 4, BitsPerComponent: 8, Columns: c.width }, Length: d.length, ...mask }), d));
    made.set(key, name);
    return name;
  };
  // Bagsiden står på hovedet øverst på arket
  const sides = { back: [-1, 0, 0, -1, s.w, half], front: [1, 0, 0, 1, 0, half] };
  for (const side of ["front", "back"]) {
    const on = mul(sides[side], P), a = area(data, side);
    const bg = data.qty <= TO_EDGE && data.bg[side];
    if (bg) body += `q ${cm(on)} ${ink(bg)} ${box(ground(data))} f Q\n`;
    body += `q ${cm(on)} ${box(a)} W n\n`;
    for (const o of data[side]) {
      const at = mul(spin(o.r), [1, 0, 0, 1, o.x, o.y]);
      if (o.t === "img") { if (images.get(o.a)) body += `q ${cm(chain([o.w, 0, 0, -o.h, -o.w / 2, o.h / 2], at))} /${await picture(o)} Do Q\n`; continue; }
      const text = await layout(o), { ops } = text, draw = (list) => list.map(([c, ...v]) => `${v.map(n).join(" ")} ${c}`).join("\n");
      if (o.box?.o > 0) {
        const { w, h } = boxSize(o, text), key = `T${Math.round(o.box.o * 100)}`;
        res.ExtGState[key] = { Type: "ExtGState", ca: Math.round(o.box.o * 100) / 100 };
        body += `q ${cm(at)} /${key} gs ${ink(o.box.c)}\n${draw(boxShape(o.box, w, h).ops)}\nf Q\n`;
      }
      if (ops.length) body += `q ${cm(at)} ${ink(o.c)}\n${draw(ops)}\nf Q\n`;
    }
    body += "Q\n";
  }
  const back = mul(sides.back, P);
  body += `q ${cm(back)} 0 0 0 1 k ${box(backMark(data))} f Q\n`;
  // Frølinjen er rigtig tekst med indlejret skrift
  out.registerFontkit(fontkit);
  const f = await out.embedFont(await (await fetch("/js/pdf/DejaVuSans-latin.ttf")).arrayBuffer(), { subset: true }), text = lineText(id), w = f.widthOfTextAtSize(text, LINE_PT) / MM, l = await lineAt(data, id);
  res.Font = { F1: f.ref };
  // Sort trykkes oven på baggrunden, og hvid slår hul i den
  body += `q ${dark ? "/K gs 0 0 0 0 k" : "/O gs 0 0 0 1 k"} BT /F1 ${LINE_PT} Tf ${chain([1 / MM, 0, 0, -1 / MM, l.x - w / 2, l.y], back).map(n).join(" ")} Tm ${f.encodeText(text)} Tj ET Q\n`;
  const a = BLEED + 0.5, b = a + 5, marks = [];
  for (const x of [0, s.w]) marks.push([x, -a, x, -b], [x, s.h + a, x, s.h + b]);
  for (const y of [0, half, s.h]) marks.push([-a, y, -b, y], [s.w + a, y, s.w + b, y]);
  res.ColorSpace.R = ctx.obj(["Separation", "All", "DeviceCMYK", { FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [1, 1, 1, 1], N: 1 }]);
  body += `q /R CS 1 SCN 0.25 w\n${marks.map(([x, y, X, Y]) => `${n(P[4] + x * MM)} ${n(P[5] - y * MM)} m ${n(P[4] + X * MM)} ${n(P[5] - Y * MM)} l S`).join("\n")}\nQ\n`;
  page.node.set(PDFName.of("Resources"), ctx.obj(res));
  page.node.set(PDFName.of("Group"), ctx.obj({ S: "Transparency", CS: "DeviceCMYK", I: true }));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(body)));
  const y = MARGIN * MM;
  page.setTrimBox(y, y, s.w * MM, s.h * MM);
  page.setBleedBox(y - BLEED * MM, y - BLEED * MM, (s.w + 2 * BLEED) * MM, (s.h + 2 * BLEED) * MM);
  out.setTitle(id); out.setProducer("Promo Seeds"); out.setCreator("Promo Seeds");
  return new File([await out.save()], `${id}-${Math.round(s.w)}x${Math.round(half)}.pdf`, { type: "application/pdf" });
}

export async function showPdf(file, canvas) {
  const pdf = await (await load(file)).open(), p = await pdf.getPage(1), flat = p.getViewport({ scale: 1 }), viewport = p.getViewport({ scale: 2000 / flat.height });
  canvas.width = viewport.width; canvas.height = viewport.height;
  await p.render({ canvas, viewport, background: "#ffffff" }).promise;
  pdf.loadingTask.destroy();
}
