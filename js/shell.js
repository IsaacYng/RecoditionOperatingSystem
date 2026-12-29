// DOS-style header and footer
import { $, h, icon, openMenu } from "./ui.js";

const PLUS = "M12 5v14M5 12h14", FIND = "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4", BELL = "M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4";
const svg = (d) => { const s = icon("secStock", 18); s.firstChild.setAttribute("d", d); return s; };
const tool = (label, d, fn, cls = "") => h("button", { type: "button", class: "top-btn " + cls, title: label, "aria-label": label, onclick: fn }, svg(d));
const navBtn = (sec) => document.querySelector('#drawer [data-sec="' + sec + '"]');
const inOpen = (sel) => document.querySelector(".sec:not([hidden]) " + sel);
const addButton = () => [...document.querySelectorAll(".sec:not([hidden]) .toolbar button")].find((b) => !b.hidden && b.textContent.startsWith("+"));
// use the open page if it can do the job, otherwise go to Exchange
function onPage(find, act, home = "secExchange") {
  if (find()) return act(find());
  navBtn(home).click();
  setTimeout(() => find() && act(find()), 150);
}

const plus = tool("Add new", PLUS, () => onPage(addButton, (b) => b.click(), $("who").textContent.includes("(Recondition)") ? "secOwn" : "secExchange"), "solid");
const search = tool("Search", FIND, () => onPage(() => inOpen('input[type="search"]'), (i) => i.focus()));
const bell = tool("Complaints", BELL, () => navBtn("secIssues").click());
const avatar = h("span", { class: "avatar" }), uname = h("span", { class: "uname" });
const profile = h("button", { type: "button", class: "top-profile dots", onclick: () => openMenu(profile, [
  [$("who").textContent, () => {}], ["Team", () => navBtn("secTeam").click()], ["Log out", () => $("logout").click(), true]]) }, avatar, uname, "\u25be");

const bar = document.querySelector(".topbar");
$("menu-btn").classList.remove("btn");
const titles = h("div", { class: "top-title" }, h("div", { class: "eyebrow" }, "Samriddhi RMS"), $("page-title"));
bar.append(titles, h("div", { class: "top-tools" }, plus, search, bell, profile));

new MutationObserver(() => {
  const name = $("who").textContent.split("@")[0];
  uname.textContent = name; avatar.textContent = name.charAt(0).toUpperCase();
  plus.hidden = $("who").textContent.includes("(Viewer)");
}).observe($("who"), { childList: true });
new MutationObserver(() => (bell.dataset.count = navBtn("secIssues").dataset.count || "")).observe(navBtn("secIssues"), { attributes: true, attributeFilter: ["data-count"] });

const link = (text, href) => h("a", { href, target: "_blank", rel: "noopener" }, text);
$("app").append(h("footer", { class: "app-footer" },
  h("div", { class: "af-brand" }, h("span", { class: "af-logo" }, icon("secOwn", 22)),
    h("div", {}, h("strong", {}, "Samriddhi And Brothers Auto Pvt. Ltd."), h("span", {}, "Authorized Bajaj Dealer \u00b7 Phidim, Panchthar"))),
  h("div", { class: "af-mid" }, h("b", {}, "RMS"), " Recondition Management System"),
  h("div", { class: "af-links" }, link("WhatsApp 9820907795", "https://wa.me/9779820907795"), link("Support", "mailto:yonghangissac@gmail.com"),
    h("span", {}, "\u00a9 " + new Date().getFullYear() + " Samriddhi And Brothers Auto"))));

