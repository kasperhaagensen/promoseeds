// Forsiden: tre sorter, der skal sås 6-8 uger efter i dag. Kortene bygges af scripts/build-sider.mjs ud fra scripts/saatider.json.
// Tiden regnes i halve måneder: 0 er første halvdel af januar, 23 er anden halvdel af december.
const box = document.getElementById("saatid"), source = document.getElementById("saatid-sorter");
const DAY = 86400000, now = Date.now();
const half = (t) => { const d = new Date(t); return d.getMonth() * 2 + (d.getDate() > 15 ? 1 : 0); };
const target = new Set();
for (let day = 42; day <= 56; day++) target.add(half(now + day * DAY));
const last = half(now + 56 * DAY);
const has = ([from, to], h) => (from <= to ? h >= from && h <= to : h >= from || h <= to);

// Fast rækkefølge i en uge ad gangen, så udvalget skifter, men ikke ved hver visning
const week = Math.floor(now / DAY / 7);
const shuffle = (id) => { let n = week * 7919; for (const c of id) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0; return Math.imul(n ^ (n >>> 15), 2654435761) >>> 0; };

const now3 = [], later = [];
for (const card of source.content.querySelectorAll("li")) {
  for (const line of card.querySelectorAll("[data-fra]")) {
    const span = [Number(line.dataset.fra), Number(line.dataset.til)];
    const o = { card, line, name: card.dataset.navn, type: card.dataset.type, outdoor: line.hasAttribute("data-ude"), mix: shuffle(card.dataset.nr) };
    const guess = card.hasAttribute("data-skoen") ? 1 : 0;
    // Jo kortere tid siden såtiden begyndte, jo højere oppe. Skøn kommer efter de sikre.
    if ([...target].some((h) => has(span, h))) now3.push({ ...o, rank: (target.has(span[0]) ? 0 : (last - span[0] + 24) % 24) * 2 + guess });
    else later.push({ ...o, next: true, rank: ((span[0] - last + 24) % 24) * 2 + guess });
  }
}
const order = (a, b) => a.rank - b.rank || a.mix - b.mix;
now3.sort(order); later.sort(order);

// Udendørs før indendørs, og helst fra hver sin slags frø
const chosen = [];
const take = (list, test) => { for (const o of list) if (chosen.length < 3 && !chosen.some((c) => c.name === o.name) && test(o)) chosen.push(o); };
const newType = (o) => !chosen.some((c) => c.type === o.type);
for (const outdoor of [true, false]) {
  take(now3, (o) => o.outdoor === outdoor && newType(o));
  take(now3, (o) => o.outdoor === outdoor);
}
take(later, () => true);

for (const { card, line, next } of chosen) {
  const copy = card.cloneNode(true), at = [...card.querySelectorAll("[data-fra]")].indexOf(line);
  copy.querySelectorAll("[data-fra]").forEach((l, i) => { if (i !== at) l.remove(); });
  if (!next) copy.querySelector("[data-naeste]").remove();
  box.querySelector("ul").append(copy);
}
if (chosen.length === 3) {
  box.querySelector(chosen.every((c) => c.next) ? "[data-nu]" : "[data-senere]").remove();
  box.hidden = false;
}
