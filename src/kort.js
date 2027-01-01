// Kortene på produktsiderne. Bruges både af scripts/build-sider.mjs og af Workeren, så nye produkter ser ud som de andre.
export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const display = "font-family: 'Bricolage Grotesque', sans-serif";

// Det, der kan rettes i fotoarkivet (src/produkter.js), står mellem de to kommentarer
export const V = (id, field, html) => `<!--v:${id}:${field}-->${html}<!--/v-->`;
export const amount = (s) => [s.gram && `${s.gram} g`, s.froe && `ca. ${s.froe} frø`].filter(Boolean).join(" · ");
const shy = (name) => esc(name).replace(/(?<=[a-zæøå])blanding$/, "&shy;blanding");

// s: { varenr, navn, sort, gram, froe, foto, oeko, plantepas }. nr erstatter linjen med varenummeret.
export const seedCard = (s, i, nr = `Varenr. ${esc(s.varenr)}`) => `<li class="card" id="${esc(s.varenr)}">
<div class="foto"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#2F5A3E" stroke-width="1.5" aria-hidden="true"><path d="M12 21V11"></path><path d="M12 11c0-4 3-7 7-7 0 4-3 7-7 7z"></path><path d="M12 14c0-3-2.5-5.5-6-5.5 0 3 2.5 5.5 6 5.5z"></path></svg>${
  V(s.varenr, "foto", s.foto ? `<img src="${esc(s.foto)}" alt="" ${i < 4 ? "" : 'loading="lazy" '}onerror="this.remove()">` : "<span>Foto er på vej</span>")}</div>
<h3>${V(s.varenr, "navn", shy(s.navn))}</h3>
${V(s.varenr, "sort", s.sort ? `<p>${esc(s.sort)}</p>` : "")}${V(s.varenr, "tekst", "")}
<p class="nr">${V(s.varenr, "maal", amount(s) ? `${esc(amount(s))}<br>` : "")}${nr}</p>
${s.oeko || s.plantepas ? `<p class="maerker">${s.oeko ? `<span>${s.oeko === "kun" ? "Økologisk" : "Fås også økologisk"}</span>` : ""}${s.plantepas ? "<span>Kræver plantepas</span>" : ""}</p>` : ""}
</li>`;

export const giftPhoto = (g, alt) => `<img src="${esc(g.foto)}" alt="${esc(alt)}" width="${g.bredde}" height="${g.hoejde}" loading="lazy">`;
// price: html med priserne, eller tom når prisen er på forespørgsel
export function giftCard(g, price) {
  const ask = V(g.id, "spoerg", `<a href="/kontakt/?om=tilbud&amp;vare=${encodeURIComponent(g.navn)}">Få et tilbud</a>`);
  return `<li class="gave" id="${g.id}">
<div class="billede">${V(g.id, "foto", g.foto ? giftPhoto(g, g.navn) + (g.ekstra ? giftPhoto(g.ekstra, g.ekstra.alt) : "") : "<span>Foto er på vej</span>")}</div>
<h2>${V(g.id, "navn", esc(g.navn))}</h2>
${V(g.id, "tekst", `<p>${esc(g.tekst)}</p>`)}
<div class="bund">${price ? `${price}<br>${ask}</p>` : `<p>Pris på forespørgsel</p>${ask}`}</div>
</li>`;
}

// e: { foto, kunde }, og id er fotoets filnavn uden endelse
export const caseCard = (id, e) => `<figure id="${id}" style="scroll-margin-top: 20px; margin: 0; background: #FFFFFF; border-radius: 28px; padding: 14px 14px 18px">${V(id, "foto", `<img src="${esc(e.foto)}" alt="Frøposer med tryk for ${esc(e.kunde)}" width="1000" height="750" loading="lazy" style="display: block; width: 100%; height: auto; border-radius: 18px">`)}<figcaption style="margin: 14px 8px 0; font-weight: 600">${V(id, "navn", esc(e.kunde))}</figcaption></figure>`;

export const tile = (href, foto, name) => `<a href="${href}" style="background: #EEF2EA; border-radius: 20px; padding: 10px 10px 16px; text-decoration: none; color: #14251B; font-weight: 600; display: flex; flex-direction: column; gap: 12px"><img src="${esc(foto)}" alt="" loading="lazy" style="width: 100%; height: 130px; object-fit: cover; border-radius: 14px"><span style="padding: 0 8px">${esc(name)} →</span></a>`;
