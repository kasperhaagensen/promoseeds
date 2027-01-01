// Sprog. Dansk er kilden, og de øvrige sprog laves ved at slå de danske tekster op i scripts/oversaettelser.json.
// Bruges både af scripts/build-sider.mjs og af Workeren (siderne bag login).
// Navn, sprogkode i HTML og teksten på sprogvælgeren øverst til højre
export const LANGS = { da: ["Dansk", "da", "DK"], sv: ["Svenska", "sv", "SE"], no: ["Norsk", "nb", "NO"], fi: ["Suomi", "fi", "FI"], en: ["English", "en", "EN"] };
const AND = { no: "og", sv: "och", fi: "ja", en: "and" };
const PAGES = "krydderurter|groentsager|blomster|blandinger|specialiteter|froeposer|froegaver|priser|kundecases|froefabrik|kontakt|forhandler";

// Hovedadressen. Links i mails og til søgemaskiner går altid hertil, også når siden er åbnet på et af de andre domæner.
export const SITE = "https://promoseeds.flowers";
export const OURS = /(^|\.)promoseeds\.(flowers|dk|se|no)$/;
export const siteOf = (url) => (OURS.test(url.hostname) ? SITE : url.origin);
// Fortæller søgemaskinerne sidens hovedadresse og dens adresse på de andre sprog. path er den danske adresse.
export const addresses = (html, path, lang) => html.replace(/(?:<!--adresser-->[\s\S]*?<!--\/adresser-->\n)?(?=<meta name="description")/, () => `<!--adresser--><link rel="canonical" href="${SITE}${prefix(lang)}${path}">${
  Object.entries(LANGS).map(([l, [, code]]) => `<link rel="alternate" hreflang="${code}" href="${SITE}${prefix(l)}${path}">`).join("")}<link rel="alternate" hreflang="x-default" href="${SITE}${path}"><!--/adresser-->\n`);

export const prefix = (lang) => (lang === "da" ? "" : `/${lang}`);
// Sproget står i adressen. Formularer sendes til /api/…?sprog=, og ellers bruges adressen på siden, de kom fra.
export function langOf(request) {
  const url = new URL(request.url);
  const of = (path) => path.match(/^\/(no|sv|fi|en)(?=\/|$)/)?.[1];
  if (of(url.pathname)) return of(url.pathname);
  if (!url.pathname.startsWith("/api/")) return "da";
  const asked = url.searchParams.get("sprog");
  if (asked && Object.hasOwn(LANGS, asked)) return asked;
  try {
    const from = new URL(request.headers.get("Referer"));
    return (from.origin === url.origin && of(from.pathname)) || "da";
  } catch {
    return "da";
  }
}

// Linket til den samme side på de andre sprog. path er den danske adresse.
export const switcher = (html, path, lang) => html.replace(/<!--sprog-->[\s\S]*?<!--\/sprog-->/, () => `<!--sprog--><nav aria-label="Vælg sprog" style="display: flex; gap: 4px; margin-left: auto">${Object.entries(LANGS).map(([l, [name, code, label]]) =>
  `<a href="${prefix(l)}${path}" lang="${code}" hreflang="${code}" title="${name}" aria-label="${name}" data-sprog style="padding: 4px 9px; border-radius: 999px; text-decoration: none; ${l === lang ? 'background: #DCE6D6; color: #14251B; font-weight: 600" aria-current="true"' : 'color: #FFFFFF"'}>${label}</a>`).join("")}</nav><!--/sprog-->`);

// {{kr.||euro}}: det første bruges på dansk, det andet på de øvrige sprog
export const currency = (html, lang) => html.replace(/\{\{([^{}|]*)\|\|([^{}]*)\}\}/g, (_, da, other) => (lang === "da" ? da : other));

const NUMBER = /\d(?:[\d.,]*\d)?/g;
// Engelsk skriver 1,000 og 0.5. De øvrige sprog beholder komma og får mellemrum mellem tusinder.
export const englishNumbers = (s) => s.replace(/\d[\d.,]*\d/g, (n) => n.replace(/\.(?=\d{3}(?!\d))/g, "_").replace(/,/g, ".").replace(/_/g, ","));
const clean = (s) => s.replace(/&shy;|\u00ad/g, "").replace(/\s+/g, " ").trim();

// Returnerer en funktion, der oversætter én tekst. Findes den ikke, bliver den stående på dansk og meldes til missing.
export function translator(words, lang, { missing, used } = {}) {
  const get = (k) => {
    if (!Object.hasOwn(words, k)) return undefined;
    used?.add(k);
    return words[k] === "=" ? k : words[k];
  };
  function find(s) {
    const exact = get(s);
    if (exact !== undefined) return exact;
    const numbers = s.match(NUMBER);
    if (numbers) {
      const pattern = get(s.replace(NUMBER, "#"));
      if (pattern !== undefined) { let i = 0; return pattern.replace(/#/g, () => numbers[i++]); }
    }
    let m;
    if ((m = s.match(/^(\p{Ll}+) – (\p{Ll}+)$/u)) && Object.hasOwn(words, m[1]) && Object.hasOwn(words, m[2])) return `${sub(m[1])} – ${sub(m[2])}`;
    if ((m = s.match(/^\/ (.+)$/))) return `/ ${sub(m[1])}`;
    if ((m = s.match(/^(.+) →$/))) return `${sub(m[1])} →`;
    if ((m = s.match(/^(.+) – Promo Seeds$/))) return `${sub(m[1])} – Promo Seeds`;
    if ((m = s.match(/^(.+) – (frøtyper hos Promo Seeds)$/))) return `${sub(m[1])} – ${sub(m[2])}`;
    if ((m = s.match(/^(Frøposer med tryk for|Frøpose med tryk for) (.+)$/))) return `${sub(m[1])} ${m[2].replace(/ og /g, ` ${AND[lang]} `)}`;
    if ((m = s.match(/^(.+), (euro pr\. stk\. uden moms)$/))) return `${sub(m[1])}, ${sub(m[2])}`;
    if ((m = s.match(/^(.+?\.) (\d+ sorter til frøposer og frøgaver\.|Vægt og antal frø er pr\. pose\.)$/))) return `${sub(m[1])} ${sub(m[2])}`;
    if ((m = s.match(/^(.+) \((B\d+)\)$/))) return `${sub(m[1])} (${m[2]})`;
    return undefined;
  }
  const digits = (s) => (lang === "en" ? englishNumbers(s) : s.replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (n) => n.replace(/\./g, "\u00a0")));
  // Oversætter en del af en tekst. Tal rettes først til sidst, så det kun sker én gang
  const sub = (s) => { const hit = find(s); if (hit === undefined && /\p{L}{2}/u.test(s)) missing?.add(s); return hit ?? s; };
  function T(text) {
    const key = clean(text);
    if (!/\p{L}{2}/u.test(key)) return digits(text.trim());
    const hit = find(key);
    if (hit === undefined) { missing?.add(key); return /^\S+@\S+$/.test(key) ? text.trim() : digits(text.trim()); }
    const out = digits(hit);
    return /&shy;|\u00ad/.test(text) ? out.replace(/(?<=\p{L}{2})(blanding|blandning|seos|sekoitus)$/u, "\u00ad$1") : out;
  }
  return T;
}

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const encode = (s) => s.replace(/&(?!shy;|nbsp;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const link = new RegExp(`^/(?:(?:${PAGES})(?:/|$)|[#?]|$)`);

function script(code, lang, words, T) {
  return code.replace(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g, (all, a, b) => {
    const q = a === undefined ? "'" : '"', raw = a ?? b;
    if (raw !== "/" && link.test(raw)) return q + prefix(lang) + raw + q;
    const text = raw.replace(/\\(['"])/g, "$1");
    if (!/^[A-ZÆØÅ]/.test(text) || !(Object.hasOwn(words, text) || /[ æøå]/.test(text))) return all;
    return q + T(text).replace(/\\/g, "\\\\").replace(new RegExp(q, "g"), `\\${q}`).replace(/</g, "\\u003c") + q;
  });
}

export function translateHtml(html, lang, words, report) {
  const T = translator(words, lang, report);
  return currency(html, lang).replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|(?<=<textarea\b[^>]*>)([^<]+)(?=<\/textarea>)|<[^>]+>|[^<]+/g, (part, open, code, close, typed) => {
    if (typed) return part; // indholdet af et tekstfelt er skrevet af brugeren
    if (open) return open.includes("application/json") ? part : open + script(code, lang, words, T) + close;
    if (part[0] !== "<") return /\S/.test(part) ? part.match(/^\s*/)[0] + encode(T(decode(part))) + part.match(/\s*$/)[0] : part;
    if (part.startsWith("<style") || part.startsWith("<!") || part.includes("data-sprog")) return part;
    if (part.startsWith("<html")) return part.replace(/lang="da"/, `lang="${LANGS[lang][1]}"`);
    return part
      .replace(/ (alt|title|placeholder|aria-label|content)="([^"]+)"/g, (all, name, v) =>
        name === "content" && !/name="description"/.test(part) ? all : ` ${name}="${encode(T(decode(v))).replace(/"/g, "&quot;")}"`)
      .replace(/ action="(\/api\/[^"?]*)"/, ` action="$1?sprog=${lang}"`)
      .replace(/ href="([^"]*)"/, (all, v) => (link.test(v) ? ` href="${prefix(lang)}${v}"` : all));
  });
}
