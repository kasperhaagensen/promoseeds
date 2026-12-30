import postgres from "postgres";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let schemaReady = false;

function reply(request, status, body) {
  const wantsJson = (request.headers.get("Accept") || "").includes("application/json");
  if (wantsJson) {
    return Response.json(body, { status });
  }
  // Uden JavaScript: send brugeren tilbage til forsiden med en besked
  const back = new URL("/", request.url);
  back.searchParams.set("tilmeldt", status < 300 ? "1" : "0");
  back.hash = "nyhedsbrev";
  return Response.redirect(back.toString(), 303);
}

async function subscribe(request, env, ctx) {
  let email = "";
  let honeypot = "";
  const type = request.headers.get("Content-Type") || "";
  if (type.includes("application/json")) {
    const data = await request.json().catch(() => ({}));
    email = String(data.email || "");
    honeypot = String(data.website || "");
  } else {
    const form = await request.formData();
    email = String(form.get("email") || "");
    honeypot = String(form.get("website") || "");
  }
  email = email.trim().toLowerCase();

  // Spam-fælde: rigtige brugere udfylder ikke det skjulte felt
  if (honeypot) return reply(request, 200, { ok: true });
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return reply(request, 400, { ok: false, error: "Skriv en gyldig e-mailadresse." });
  }

  const sql = postgres(env.HYPERDRIVE.connectionString, { max: 5, fetch_types: false });
  try {
    if (!schemaReady) {
      await sql`
        create table if not exists newsletter_subscribers (
          id bigserial primary key,
          email text not null unique,
          language text not null default 'da',
          created_at timestamptz not null default now()
        )`;
      schemaReady = true;
    }
    await sql`
      insert into newsletter_subscribers (email, language)
      values (${email}, 'da')
      on conflict (email) do nothing`;
    return reply(request, 200, { ok: true });
  } catch (err) {
    console.error("newsletter insert failed", err);
    return reply(request, 500, { ok: false, error: "Noget gik galt. Prøv igen senere." });
  } finally {
    ctx.waitUntil(sql.end());
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/newsletter") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      }
      return subscribe(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
