// Logger ud efter 15 minutter uden aktivitet. Serveren lukker selv sessionen efter samme tid (src/auth.js).
const IDLE = 15 * 60 * 1000, PING = 60 * 1000, KEY = "forhandler-aktiv";
const base = location.pathname.match(/^\/(no|sv|fi|en)(?=\/)/)?.[0] || "";
const read = () => Number(localStorage.getItem(KEY)) || 0;
let last = Date.now(), pinged = Date.now(), leaving = false;
localStorage.setItem(KEY, last);
const active = () => {
  last = Date.now();
  if (last - read() > 5000) localStorage.setItem(KEY, last); // andre faner ser også aktiviteten
};
for (const type of ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "change"]) addEventListener(type, active, { passive: true, capture: true });
async function leave() {
  if (leaving) return;
  leaving = true;
  await fetch("/api/logud", { method: "POST", redirect: "manual" }).catch(() => {});
  location.replace(`${base}/forhandler/login/?svar=inaktiv`);
}
async function check() {
  if (window.optaget) active();
  const now = Date.now(), seen = Math.max(last, read());
  if (now - seen >= IDLE) return leave();
  if (seen > pinged && now - pinged >= PING) {
    pinged = now;
    const r = await fetch("/api/aktiv", { method: "POST" }).catch(() => null);
    if (r?.status === 401) leave();
  }
}
setInterval(check, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
