// Minimal XML-RPC-klient til Ubivox.
// Dokumentation: https://kb.ubivox.com/api/latest/html/methods.html

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlUnescape(s) {
  return String(s)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function encodeValue(v) {
  if (typeof v === "boolean") return `<value><boolean>${v ? 1 : 0}</boolean></value>`;
  if (typeof v === "number" && Number.isInteger(v)) return `<value><int>${v}</int></value>`;
  if (Array.isArray(v)) return `<value><array><data>${v.map(encodeValue).join("")}</data></array></value>`;
  return `<value><string>${xmlEscape(v)}</string></value>`;
}

// Læser en <value>…</value> som tal eller tekst
function scalar(valueXml) {
  const m = valueXml.match(/<(int|i4|string)>([\s\S]*?)<\/\1>/);
  const raw = m ? m[2] : valueXml.replace(/<\/?value>/g, "");
  return xmlUnescape(raw.trim());
}

export class UbivoxFault extends Error {
  constructor(code, message) {
    super(`Ubivox fault ${code}: ${message}`);
    this.code = code;
  }
}

// API-nøglen er den adgangskode, Ubivox laver under Konto → Brugere og sikkerhed → API-godkendelse.
// Brugernavnet er kundenavnet; som standard det samme som kontonavnet i adressen.
function credentials(env) {
  return {
    user: env.UBIVOX_USERNAME || env.UBIVOX_ACCOUNT,
    key: env.UBIVOX_API_KEY || env.UBIVOX_PASSWORD,
  };
}

// UBIVOX_API_URL: den fulde API-adresse fra Ubivox' API-side, hvis den ikke er <kunde>.clients.ubivox.com
function apiUrl(env) {
  if (env.UBIVOX_API_URL) return env.UBIVOX_API_URL;
  return `https://${env.UBIVOX_ACCOUNT}.clients.ubivox.com/xmlrpc/`;
}

export function ubivoxConfigured(env) {
  const c = credentials(env);
  return Boolean((env.UBIVOX_API_URL || env.UBIVOX_ACCOUNT) && c.user && c.key);
}

async function rawCall(env, method, params) {
  const body =
    `<?xml version="1.0" encoding="UTF-8"?><methodCall><methodName>${method}</methodName>` +
    `<params>${params.map((p) => `<param>${encodeValue(p)}</param>`).join("")}</params></methodCall>`;
  const res = await fetch(apiUrl(env), {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      Authorization: "Basic " + btoa(`${credentials(env).user}:${credentials(env).key}`),
    },
    body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Ubivox HTTP ${res.status}: ${text.slice(0, 200)}`);
  if (text.includes("<fault>")) {
    const code = Number((text.match(/<name>faultCode<\/name>\s*<value>\s*<(?:int|i4)>(-?\d+)</) || [])[1]);
    const msg = (text.match(/<name>faultString<\/name>\s*(<value>[\s\S]*?<\/value>)/) || [])[1] || "";
    throw new UbivoxFault(code, scalar(msg));
  }
  return text;
}

// Ubivox bruger navnerummet "mailer"; ældre konti "ubivox"
async function call(env, method, params) {
  try {
    return await rawCall(env, `mailer.${method}`, params);
  } catch (e) {
    if (e instanceof UbivoxFault && e.code === 6002) return rawCall(env, `ubivox.${method}`, params);
    throw e;
  }
}

// UBIVOX_LIST kan være ID'er ("42" eller "42,60") eller listens navn ("Nyhedsbrev")
let cachedLists = null;
async function resolveLists(env) {
  const wanted = String(env.UBIVOX_LIST || "Nyhedsbrev").trim();
  if (/^\d+(\s*,\s*\d+)*$/.test(wanted)) return wanted.split(",").map((s) => parseInt(s, 10));
  if (cachedLists && cachedLists.name === wanted) return cachedLists.ids;

  const xml = await call(env, "list_maillists", []);
  const lists = [...xml.matchAll(/<struct>([\s\S]*?)<\/struct>/g)].map((m) => {
    const fields = {};
    for (const f of m[1].matchAll(/<member>\s*<name>([\s\S]*?)<\/name>\s*(<value>[\s\S]*?<\/value>)\s*<\/member>/g)) {
      fields[f[1].trim()] = scalar(f[2]);
    }
    return fields;
  });
  const match = lists.find((l) => (l.title || "").trim().toLowerCase() === wanted.toLowerCase());
  if (!match) {
    throw new Error(`Ubivox-listen "${wanted}" findes ikke. Lister: ${lists.map((l) => `${l.id}=${l.title}`).join(", ")}`);
  }
  cachedLists = { name: wanted, ids: [parseInt(match.id, 10)] };
  return cachedLists.ids;
}

// Opretter tilmelding på listen. Ubivox sender selv bekræftelsesmail, når optin er true.
export async function createSubscription(env, email, consentText) {
  const lists = await resolveLists(env);
  const optin = String(env.UBIVOX_OPTIN ?? "true") !== "false";

  let status = "created";
  try {
    await call(env, "create_subscription", [email, lists, optin]);
  } catch (e) {
    if (e instanceof UbivoxFault && e.code === 1003) status = "already";
    else throw e;
  }

  // Gem samtykke-detaljer (GDPR). Fejl her stopper ikke tilmeldingen.
  if (status === "created" && consentText) {
    for (const list of lists) {
      try {
        await call(env, "set_subscription_consent_details", [email, list, consentText]);
      } catch (e) {
        console.warn("Ubivox consent details not saved", e.message);
      }
    }
  }
  return { status, optin, lists };
}
