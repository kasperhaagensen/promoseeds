// Prøveudgave: AI forlænger grafikken ud til trykkanten. Kun for admin.
// Ét billede på 1,2 megapixel (over 210 DPI på den største pose) koster ca. 1.590 neurons (ca. 0,0175 USD). Workers AI har 10.000 gratis om dagen,
// så loftet på 5 om dagen holder sig inden for det gratis. Sæt det ikke op uden at regne efter.
import { withDb } from "./auth.js";

const MODEL = "@cf/black-forest-labs/flux-2-klein-9b";
export const PER_DAY = 5;
const PROMPT = "Outpaint this image to its edges. The center is finished artwork: keep it exactly as it is, same position, same scale, same colors. The outer border is only a rough mirrored placeholder. Repaint that border so the photo, texture, pattern or background from the center continues naturally and seamlessly all the way to the edges. Do not add text, letters, logos, frames, borders or new objects in the border.";
let ready = false;

export async function extend(request, env, url, headers) {
  const answer = (status, error, left) => Response.json({ ok: false, error, left }, { status, headers });
  const w = Number(url.searchParams.get("b")), h = Number(url.searchParams.get("h")), size = Number(request.headers.get("Content-Length"));
  const side = (v) => Number.isInteger(v) && v >= 256 && v <= 1920 && v % 16 === 0;
  if (!side(w) || !side(h) || w * h > 1250000 || !size || size > 1500000 || request.headers.get("Content-Type") !== "image/png") return answer(400, "Billedet kan ikke bruges");
  if (!env.AI) return answer(503, "AI er ikke slået til");
  const picture = await request.arrayBuffer();
  // Tæl først, så to hurtige klik ikke kommer over loftet. Dagen følger UTC, ligesom Cloudflares gratis kvote.
  const [row] = await withDb(env, async (sql) => {
    if (!ready) { await sql`create table if not exists site_ai_usage (day date primary key, used int not null)`; ready = true; }
    return await sql`insert into site_ai_usage (day, used) values ((now() at time zone 'utc')::date, 1)
      on conflict (day) do update set used = site_ai_usage.used + 1 where site_ai_usage.used < ${PER_DAY} returning used`;
  });
  if (!row) return answer(429, "Dagens gratis billeder er brugt. Prøv igen i morgen.", 0);
  const left = PER_DAY - row.used;
  try {
    const form = new FormData();
    form.append("prompt", PROMPT);
    form.append("input_image_0", new Blob([picture], { type: "image/png" }), "side.png");
    form.append("width", String(w));
    form.append("height", String(h));
    const body = new Response(form), out = await env.AI.run(MODEL, { multipart: { body: body.body, contentType: body.headers.get("Content-Type") } });
    if (!out?.image) throw new Error("intet billede");
    return new Response(Buffer.from(out.image, "base64"), { headers: { ...headers, "Content-Type": "application/octet-stream", "X-Tilbage": String(left) } });
  } catch (err) {
    // Fejlede kaldet, tæller det ikke med
    console.error("ai extend failed", err?.message);
    await withDb(env, (sql) => sql`update site_ai_usage set used = greatest(0, used - 1) where day = (now() at time zone 'utc')::date`).catch(() => {});
    return answer(502, "AI kunne ikke lave billedet lige nu. Prøv igen om lidt.", left + 1);
  }
}
