// Ord må ikke deles midt over. Er et ord bredere end sin plads, bliver teksten i stedet lidt mindre.
const all = () => document.querySelectorAll("h1, h2, h3, .card p");
function fit() {
  const list = [...all()].filter((e) => e.clientWidth > 1);
  for (const e of list) { e.style.fontSize = ""; e.style.overflowWrap = "normal"; }
  for (const [e, need, have, size] of list.map((e) => [e, e.scrollWidth, e.clientWidth, parseFloat(getComputedStyle(e).fontSize)])) {
    if (need > have) e.style.setProperty("font-size", `${Math.max(12, Math.floor((size * have / need) * 10 - 1) / 10)}px`, "important");
    // Kan det stadig ikke være der, må ordet hellere deles end stikke ud
    if (need > have && e.scrollWidth > e.clientWidth) e.style.overflowWrap = "";
  }
}
fit();
document.fonts?.ready.then(fit);
let width = innerWidth;
addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; fit(); } });
