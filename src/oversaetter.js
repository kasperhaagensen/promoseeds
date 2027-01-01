// Oversætter de danske tekster, som admin skriver i fotoarkivet. Først slås de op i ordbogen, og resten oversættes med Workers AI.
// Workers AI har 10.000 neurons gratis om dagen. Billederne i forlaeng.js kan bruge 7.950 af dem, så teksterne må højst bruge 2.000.
// Et produkt på fire sprog koster ca. 50. Sæt ikke loftet op uden at regne efter, for på Workers Paid koster alt over de 10.000 penge.
import { withDb } from "./auth.js";
import { ordbog } from "./ordbog.js";
import { translator } from "./oversaet.js";
import { varer } from "./varer.js";

// Model og pris i neurons pr. million tokens ind og ud. Den anden bruges, hvis den første fejler eller svarer forkert.
const MODELS = [["@cf/google/gemma-4-26b-a4b-it", 9091, 27273], ["@cf/mistralai/mistral-small-3.1-24b-instruct", 31876, 50488]];
export const PER_DAY = 2000;
const TIMEOUT = 40000;
const NAMES = { sv: "Swedish", no: "Norwegian Bokmål", fi: "Finnish", en: "British English" };
let ready = false;

// Ordbogens oversættelse, eller undefined hvis den ikke har hele teksten
export function known(text, lang) {
  const missing = new Set(), out = translator(ordbog[lang], lang, { missing })(text);
  return missing.size ? undefined : out;
}

const example = (id, lang) => {
  const v = varer.find((x) => x.id === id), da = {}, to = {};
  for (const f of ["navn", "sort", "tekst"]) if (v?.[f]) { da[f] = v[f]; to[f] = known(v[f], lang) ?? v[f]; }
  return [{ role: "user", content: JSON.stringify(da) }, { role: "assistant", content: JSON.stringify(to) }];
};
const prompt = (lang, texts) => [
  { role: "system", content: `You translate product texts from Danish to ${NAMES[lang]} for the website of Promo Seeds, which sells seed packets and promotional gifts with seeds to companies.
The input is a JSON object. Answer with only a JSON object that has exactly the same keys and the translated texts as values.
- "navn" is the name of a plant, product or category. Use the common ${NAMES[lang]} name of the plant.
- "sort" is the plant variety. Keep variety names, Latin names, brand names and product codes unchanged. Translate ordinary words.
- Keep every number and unit, and write numbers as digits when the Danish text does.
- Write natural, correct ${NAMES[lang]}. Address the customer in the plural, as in the examples. Keep line breaks. Do not add or leave out anything.` },
  ...example("terrakottapotte", lang), ...example("B10080", lang),
  { role: "user", content: JSON.stringify(texts) },
];

// Alle tal skal være med. 1.000, 1 000 og 1,000 er det samme tal.
const digits = (s) => (s.match(/\d(?:[\d.,\s]*\d)?/g) || []).map((n) => n.replace(/\D/g, "")).sort().join(" ");
function check(answer, texts) {
  const raw = typeof answer === "string" ? answer : answer?.choices?.[0]?.message?.content ?? answer?.response;
  const data = raw && typeof raw === "object" ? raw : JSON.parse(String(raw ?? "").match(/\{[\s\S]*\}/)?.[0] || "null");
  const out = {};
  for (const [f, da] of Object.entries(texts)) {
    const s = typeof data?.[f] === "string" ? data[f].replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]+/gu, " ").trim() : "";
    if (!s || s.length > 40 + da.length * 2.5 || (da.length > 60 && s.length < da.length * 0.4)) throw new Error(`${f} har en forkert længde`);
    if (digits(s) !== digits(da)) throw new Error(`${f} har andre tal`);
    out[f] = f === "tekst" ? s : s.replace(/\n+/g, " ");
  }
  return out;
}

const size = (messages) => messages.reduce((n, m) => n + m.content.length, 0);
const cost = ([, into, out], a, b) => (a * into + b * out) / 1e6;
// Højeste pris: begge modeller bliver spurgt og svarer så langt, de må
const plan = (lang, texts) => {
  const messages = prompt(lang, texts), max = 120 + Math.ceil(JSON.stringify(texts).length * 1.1), tokens = size(messages) / 2;
  return { lang, texts, messages, max, tokens, worst: MODELS.reduce((n, m) => n + cost(m, tokens, max), 0) };
};
async function ask(env, job, spent) {
  for (const model of MODELS) {
    let timer, paid = cost(model, job.tokens, job.max);
    try {
      const first = model === MODELS[0];
      const answer = await Promise.race([
        env.AI.run(model[0], { messages: job.messages, temperature: 0.1, ...(first ? { max_completion_tokens: job.max, chat_template_kwargs: { enable_thinking: false } } : { max_tokens: job.max }) }),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error("intet svar i tide")), TIMEOUT); }),
      ]);
      const u = answer?.usage;
      if (u?.prompt_tokens > 0) paid = Math.min(paid, cost(model, u.prompt_tokens, u.completion_tokens || 0));
      return check(answer, job.texts);
    } catch (err) {
      console.error("translation failed", job.lang, model[0], err?.message);
    } finally {
      clearTimeout(timer);
      spent.push(paid);
    }
  }
  return null;
}

// wanted: { sv: { navn: "dansk tekst" }, … }. Svarer med { texts: de felter, der blev oversat, limit: true hvis dagens kvote er brugt }.
export async function oversaet(env, wanted) {
  const texts = {}, jobs = [];
  for (const [lang, fields] of Object.entries(wanted)) {
    const rest = {};
    for (const [f, da] of Object.entries(fields)) {
      const hit = known(da, lang);
      if (hit === undefined) rest[f] = da; else (texts[lang] ||= {})[f] = hit;
    }
    if (Object.keys(rest).length) jobs.push(plan(lang, rest));
  }
  if (!jobs.length) return { texts };
  if (!env.AI) return { texts };
  // Det højeste beløb lægges til side først, så flere på én gang ikke kommer over loftet. Det ubrugte lægges tilbage.
  const worst = Math.ceil(jobs.reduce((n, j) => n + j.worst, 0));
  try {
    const [row] = await withDb(env, async (sql) => {
      if (!ready) {
        await sql`create table if not exists site_ai_usage (day date primary key, used int not null)`;
        await sql`alter table site_ai_usage add column if not exists texts int not null default 0`;
        ready = true;
      }
      return await sql`insert into site_ai_usage (day, used, texts) values ((now() at time zone 'utc')::date, 0, ${worst})
        on conflict (day) do update set texts = site_ai_usage.texts + ${worst} where site_ai_usage.texts + ${worst} <= ${PER_DAY} returning texts`;
    });
    if (!row) return { texts, limit: true };
  } catch (err) {
    console.error("translation quota failed", err?.message);
    return { texts };
  }
  const spent = [];
  for (const [i, answer] of (await Promise.all(jobs.map((j) => ask(env, j, spent)))).entries()) if (answer) Object.assign((texts[jobs[i].lang] ||= {}), answer);
  const unused = worst - Math.ceil(spent.reduce((a, b) => a + b, 0));
  if (unused > 0) await withDb(env, (sql) => sql`update site_ai_usage set texts = greatest(0, texts - ${unused}) where day = (now() at time zone 'utc')::date`).catch((err) => console.error("translation quota failed", err?.message));
  return { texts };
}
