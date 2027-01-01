// Nyt projekt: baggrundsfarven kan kun vælges ved 10.000 poser eller færre
import { picker, readyColours } from "./design-farve.js";
const $ = (id) => document.getElementById(id), form = $("ny");
const show = () => { const few = form.qty.valueAsNumber <= 10000; $("farvevalg").hidden = !few; $("ingenfarve").hidden = few || !form.qty.value; };
form.qty.addEventListener("input", show);
show();
await readyColours();
const colours = picker($("farve"), "Baggrundsfarve", (v) => { form.bg.value = v.join(" "); });
// Browseren kan huske felterne, når man går tilbage
colours.set(form.bg.value.split(" ").map(Number));
