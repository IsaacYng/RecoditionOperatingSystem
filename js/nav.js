// Bottom bar for phones: the four daily places and one add button.
import { h, icon } from "./ui.js";

const drawerBtn = (sec) => document.querySelector('#drawer [data-sec="' + sec + '"]');
const tab = (label, sec, fn) => h("button", { type: "button", "data-go": sec, onclick: fn || (() => drawerBtn(sec).click()) }, sec ? icon(sec, 22) : "", h("span", {}, label));
const add = tab("Add", "", () => document.querySelector(".top-tools > button")?.click());
add.className = "bn-add"; add.setAttribute("aria-label", "Add new");
add.prepend(h("b", { "aria-hidden": "true" }, "+"));
const nav = h("nav", { class: "bottom-nav", "aria-label": "Main" }, tab("Home", "secDashboard"), tab("Exchange", "secExchange"), add,
  tab("Ledger", "secLedger"), tab("Menu", "", () => document.getElementById("menu-btn").click()));
nav.lastChild.prepend(h("b", { "aria-hidden": "true" }, "\u2630"));
document.getElementById("app").append(nav);
// mark the open page
const mark = () => nav.querySelectorAll("[data-go]").forEach((b) => b.dataset.go && b.classList.toggle("on", !document.getElementById(b.dataset.go).hidden));
document.querySelectorAll("section.sec").forEach((s) => new MutationObserver(mark).observe(s, { attributes: true, attributeFilter: ["hidden"] }));
mark();
