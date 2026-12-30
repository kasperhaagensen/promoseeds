import { LANGS, langOf, prefix } from "./oversaet.js";

// Kontaktformularen på /kontakt/. Sender en mail via Cloudflare Email Service (binding EMAIL).
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const SUBJECTS = { tilbud: "Tilbud", forhandler: "Forhandler", kontakt: "Henvendelse" };

const line = (v, max) => String(v ?? "").replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim().slice(0, max);
const block = (v) => String(v ?? "").replace(/\r\n?/g, "\n").trim();

// Koderne oversættes til tekst på /kontakt/
function reply(request, status, code, reason) {
  if ((request.headers.get("Accept") || "").includes("application/json")) {
    return Response.json({ ok: status < 300, code, reason }, { status });
  }
  return Response.redirect(new URL(`${prefix(langOf(request))}/kontakt/?svar=${code}`, request.url).toString(), 303);
}

export async function contact(request, env) {
  let data;
  try {
    data = Object.fromEntries(await request.formData());
  } catch {
    return reply(request, 400, "fejl");
  }
  // Spam-fælde: rigtige brugere udfylder ikke det skjulte felt
  if (data.website) return reply(request, 200, "sendt");

  const email = line(data.email, 255);
  const name = line(data.navn, 120);
  const company = line(data.virksomhed, 160);
  const message = block(data.besked);
  if (!EMAIL_RE.test(email) || email.length > 254) return reply(request, 400, "ugyldig");
  if (!name || !company || !message) return reply(request, 400, "mangler");
  if (message.length > 5000) return reply(request, 400, "lang");

  const ip = request.headers.get("CF-Connecting-IP") || "ukendt";
  if (env.NEWSLETTER_LIMIT && !(await env.NEWSLETTER_LIMIT.limit({ key: `kontakt:${ip}` })).success) {
    return reply(request, 429, "vent");
  }

  const about = Object.hasOwn(SUBJECTS, data.om) ? SUBJECTS[data.om] : SUBJECTS.kontakt;
  try {
    await env.EMAIL.send({
      from: { email: env.CONTACT_FROM, name: "Promo Seeds hjemmeside" },
      to: env.CONTACT_TO,
      replyTo: { email, name },
      subject: `${about} fra ${company} (${name})`,
      text: `Navn: ${name}
Virksomhed: ${company}
E-mail: ${email}

Hvad ønsker kunden:
${message}

---
Kom fra siden: ${line(data.fra, 300) || "ukendt"}
Trykkede på: ${about}
Sprog: ${LANGS[langOf(request)][0]}
`,
    });
    return reply(request, 200, "sendt");
  } catch (err) {
    console.error("contact mail failed", err?.code, err?.message);
    // Fejlkoden fra Email Service viser, hvad der mangler i opsætningen
    return reply(request, 502, "fejl", err?.code || String(err?.message || err).slice(0, 200));
  }
}
