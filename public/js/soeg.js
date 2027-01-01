// Søgning i produkter og sider. Listen hentes fra /api/soeg, første gang der søges, så rettelser og nye produkter er med.
const box = document.getElementById("soeg"), input = document.getElementById("soeg-felt"), list = document.getElementById("soeg-liste"), note = document.getElementById("soeg-note"), none = document.getElementById("soeg-ingen");
const lang = location.pathname.match(/^\/(no|sv|fi|en)(?=\/)/)?.[1] || "da";
// "Grøntsager", "grontsager" og "GRØNTSAGER" er det samme
const fold = (s) => s.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "o").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const say = (id) => document.getElementById(`soeg-${id}`).textContent;
const words = (x) => [x.n, x.s, x.k, x.nr, x.t].filter(Boolean).join(" ");
let items, loading;
const load = () => (loading ||= fetch(`/api/soeg?sprog=${lang}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
  items = d.map((x) => ({ ...x, name: fold(x.n), sub: fold(x.s || ""), all: fold(words(x)), raw: words(x).toLowerCase() }));
}).catch((err) => { loading = null; throw err; }));

// Ét forkert, manglende eller ekstra bogstav
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const starts = (text, w) => text.startsWith(w) || text.includes(` ${w}`) || text.includes(`-${w}`);
const points = (x, w) => (x.name === w ? 0 : x.name.startsWith(w) ? 1 : starts(x.name, w) ? 2 : x.name.includes(w) ? 3 : starts(x.sub, w) ? 4 : !x.all.includes(w) ? null : (x.k ? 5 : 8) + (starts(x.all, w) ? 0 : 1));
function find(q) {
  const typed = q.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const score = (test) => items.map((x, i) => {
    let sum = 0;
    for (const w of typed) { const p = test(x, fold(w), w); if (p === null) return null; sum += p; }
    return { x, sum, i };
  }).filter(Boolean).sort((a, b) => a.sum - b.sum || a.i - b.i).map((r) => r.x);
  // Først som det er skrevet, så "blå" ikke finder "blandede". Derefter uden hensyn til æ, ø, å og til sidst med en slåfejl.
  const exact = score((x, w, raw) => (x.raw.includes(raw) ? points(x, w) : null));
  if (exact.length) return exact;
  const loose = score(points);
  return loose.length ? loose : score((x, w) => points(x, w) ?? (w.length > 3 && x.name.split(/[\s-]+/).some((n) => near(w, n) || near(w, n.slice(0, w.length))) ? 7 : null));
}

const el = (tag, text) => { const e = document.createElement(tag); if (text) e.textContent = text; return e; };
function row(x) {
  const li = el("li"), a = el("a"), words = el("span"), img = el(x.f ? "img" : "i");
  a.href = x.u;
  if (x.f) { img.src = x.f; img.alt = ""; img.loading = "lazy"; }
  words.append(el("strong", x.n), el("small", [x.s, x.k, x.nr].filter(Boolean).join(" · ")));
  a.append(img, words);
  li.append(a);
  return li;
}
let turn = 0;
async function search() {
  const q = input.value.trim(), mine = ++turn;
  none.hidden = true;
  if (fold(q).length < 2) { list.replaceChildren(); note.textContent = ""; return; }
  try { await load(); } catch { if (mine === turn) { list.replaceChildren(); note.textContent = say("fejl"); } return; }
  if (mine !== turn) return;
  const hits = find(q);
  list.replaceChildren(...hits.slice(0, 40).map(row));
  list.scrollTop = 0;
  note.textContent = !hits.length ? "" : hits.length === 1 ? say("en") : say("flere").replace("{0}", hits.length);
  none.hidden = hits.length > 0;
}
input.addEventListener("input", search);
document.getElementById("soeg-form").addEventListener("submit", async (e) => { e.preventDefault(); await search(); list.querySelector("a")?.click(); });
document.getElementById("soeg-knap").addEventListener("click", () => { box.showModal(); input.select(); load().catch(() => {}); });
document.getElementById("soeg-luk").addEventListener("click", () => box.close());
// Luk ved klik ved siden af, og når man vælger noget på den side, man står på
box.addEventListener("click", (e) => { if (e.target === box || e.target.closest("#soeg-liste a")) box.close(); });
