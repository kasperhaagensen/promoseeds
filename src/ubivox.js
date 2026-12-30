// Klient til Ubivox' REST-API.
// Dokumentation: https://documentation.ubivox.com/
// Kræver UBIVOX_API_KEY (API-nøgle) og UBIVOX_PASSWORD (API secret).

const API = "https://api.ubivox.com/loyalty";

export class UbivoxError extends Error {
  constructor(status, body) {
    super(`Ubivox HTTP ${status}: ${body.slice(0, 200)}`);
    this.status = status;
    this.body = body;
  }
}

function credentials(env) {
  return {
    key: String(env.UBIVOX_API_KEY || "").trim(),
    secret: String(env.UBIVOX_PASSWORD || "").trim(),
  };
}

export function ubivoxConfigured(env) {
  const { key, secret } = credentials(env);
  return Boolean(key && secret);
}

// Signaturen er base64 af HMAC-SHA256 skrevet som hex-tekst (ikke af de rå bytes)
async function authHeaders(env) {
  const { key, secret } = credentials(env);
  const timestamp = new Date().toUTCString();
  const enc = new TextEncoder();
  const hmacKey = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(timestamp));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return {
    "X-Request-Timestamp": timestamp,
    Authorization: "Basic " + btoa(`${key}:${btoa(hex)}`),
  };
}

async function call(env, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(await authHeaders(env)),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (!res.ok) throw new UbivoxError(res.status, text);
  return text ? JSON.parse(text) : null;
}

// UBIVOX_LIST er listens navn ("Nyhedsbrev") eller dens ID
let cachedList = null;
async function resolveList(env) {
  const wanted = String(env.UBIVOX_LIST || "Nyhedsbrev").trim();
  if (/^\d+$/.test(wanted)) return Number(wanted);
  if (cachedList?.name === wanted) return cachedList.id;

  const lists = await call(env, "GET", "/v1/lists");
  const matches = lists.filter((l) => String(l.name).trim().toLowerCase() === wanted.toLowerCase());
  if (matches.length !== 1) {
    throw new Error(`Fandt ${matches.length} Ubivox-lister med navnet "${wanted}"`);
  }
  cachedList = { name: wanted, id: Number(matches[0].id) };
  return cachedList.id;
}

// Returnerer "pending" (Ubivox afventer bekræftelse), "active" eller
// "exists" (allerede tilmeldt, eller tidligere afmeldt og derfor spærret).
export async function subscribe(env, email, consent) {
  const list = await resolveList(env);
  try {
    const res = await call(env, "POST", `/v1/lists/${list}/members`, { email, consent });
    return res?.status === "temporary" ? "pending" : "active";
  } catch (e) {
    if (e instanceof UbivoxError && e.status === 400 && e.body.includes("member_exists")) return "exists";
    throw e;
  }
}

// Returnerer true, hvis adressen blev afmeldt, og false, hvis den ikke stod på listen.
export async function unsubscribe(env, email) {
  const list = await resolveList(env);
  // Uden "lists" afmelder Ubivox adressen fra alle kontoens lister
  if (!Number.isInteger(list) || list <= 0) throw new Error("Ugyldigt Ubivox-liste-ID");
  try {
    await call(env, "DELETE", "/v2/lists/members/byfield", { field: "email", value: email, lists: [list] });
    return true;
  } catch (e) {
    if (e instanceof UbivoxError && e.status === 400 && e.body.includes("does not have a member")) return false;
    throw e;
  }
}

// Læser kun: kan siden logge ind i Ubivox og finde listen? Indeholder ingen nøgler eller kontaktdata.
export async function status(env) {
  const { key, secret } = credentials(env);
  const result = { UBIVOX_API_KEY: Boolean(key), UBIVOX_PASSWORD: Boolean(secret), ubivox: "ikke sat op" };
  if (!key || !secret) return result;
  try {
    await resolveList(env);
    result.ubivox = "ok";
  } catch (e) {
    console.error("Ubivox status check failed", e);
    result.ubivox = e instanceof UbivoxError ? `HTTP ${e.status}` : `fejl: ${e.name}`;
  }
  return result;
}
