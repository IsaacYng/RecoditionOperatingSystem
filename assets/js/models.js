import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, collection, onSnapshot, doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, setMsg, canWrite } from "./ui.js";

// Web config of the Bajaj DOS project (public identifiers, not secrets)
const app = initializeApp({ apiKey: "AIzaSyAXQW4khEovrBUtP5JpYFTUch_p5KT-8F8", authDomain: "first-project-2082-12-26.firebaseapp.com",
  projectId: "first-project-2082-12-26", appId: "1:545170954251:web:0d2f7905834af3b0be8f0e" }, "dos");
const auth = getAuth(app), dos = getFirestore(app);

const models = h("datalist", { id: "dos-models" }), chassis = h("datalist", { id: "dos-chassis" });
const stock = { inventory: [], hh_inventory: [] };
let subs = [], chalans = [];
const fill = (names) => models.replaceChildren(...names.map((n) => h("option", { value: n })));
const msg = h("div", { class: "status", hidden: true });
const email = h("input", { type: "email", placeholder: "name@example.com", required: true, autocomplete: "username" });
const pass = h("input", { type: "password", placeholder: "Your DOS password", required: true, autocomplete: "current-password" });
const go = h("button", { class: "btn", type: "submit" }, "Connect");
const form = h("form", { class: "panel modal dos-form", hidden: true }, h("h3", {}, "Connect Bajaj DOS"),
  h("div", { class: "muted" }, "Log in once on this device. The password is not saved."),
  h("label", {}, "DOS email", email), h("label", {}, "DOS password", pass), msg,
  h("p", {}, go, btn("Close", "", () => { form.reset(); form.hidden = true; })));
const state = h("span", { class: "muted" });
const linkBtn = btn("Connect DOS (live)", "", () => (auth.currentUser ? signOut(auth) : ((form.hidden = false), setMsg(msg, ""))));

const units = () => [...stock.inventory, ...stock.hh_inventory].filter((u) => u.chassis);
function drawChassis() {
  const all = units().sort((a, b) => (a.status === "Sold") - (b.status === "Sold"));
  chassis.replaceChildren(...all.map((u) => h("option", { value: u.chassis, "data-model": u.model || "", label: [u.model, u.status].filter(Boolean).join(" \u00b7 ") })));
  state.textContent = " Live: " + all.length + " chassis";
}
const fail = (e) => (state.textContent = " DOS: " + (e.code || e.message));

// DOS data is downloaded only when the Exchange page is opened, so other pages start faster
function listen() {
  if (subs.length || !auth.currentUser) return;
  subs = ["inventory", "hh_inventory"].map((c) => onSnapshot(collection(dos, c), (s) => { stock[c] = s.docs.map((d) => d.data()); drawChassis(); }, fail));
  subs.push(onSnapshot(collection(dos, "chalans"), (s) => (chalans = s.docs.map((d) => d.data())), fail));
  subs.push(onSnapshot(collection(dos, "bikes"), (s) => {
    const names = [...new Set(s.docs.map((d) => String(d.data().name || d.data().model || "").trim()).filter(Boolean))].sort();
    if (!names.length) return;
    fill(names);
    if (canWrite("exchange")) setDoc(doc(db, "settings", "models"), { names, updatedAt: serverTimestamp() }).catch(() => {});
  }, fail));
}

onAuthStateChanged(auth, (user) => {
  subs.forEach((stop) => stop()); subs = [];
  stock.inventory = []; stock.hh_inventory = []; chalans = []; chassis.replaceChildren(); state.textContent = "";
  linkBtn.textContent = user ? "Disconnect DOS" : "Connect DOS (live)";
  if (!user) return;
  if (!document.getElementById("secExchange").hidden) listen();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  go.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email.value.trim(), pass.value);
    form.reset(); form.hidden = true;
  } catch (err) { setMsg(msg, "Login failed: " + (err.code || err.message), "error"); }
  finally { go.disabled = false; }
});

// A different model clears a chassis that belongs to another one
document.addEventListener("change", (e) => {
  if (e.target.dataset.list !== "dos-models") return;
  const box = e.target.form?.querySelector('[data-list="dos-chassis"], [list="dos-chassis"]');
  const unit = box && units().find((u) => u.chassis.toUpperCase() === box.value.trim().toUpperCase());
  if (unit && unit.model !== e.target.value) box.value = "";
});

// Buyer details from the DOS chalan (or the sold unit) replace what was typed
function importCustomer(form, no, unit) {
  const slip = chalans.filter((c) => no && String(c.chassis || "").trim().toUpperCase() === no)
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
  const phones = String(slip?.contact || "").split(/[,\/;]+/).map((p) => p.trim()).filter(Boolean);
  const found = [slip?.custName || (unit?.status === "Sold" ? unit.customerName : ""), phones[0], phones[1], slip?.address];
  const inputs = [...form.querySelectorAll("[data-key]")];
  ["customerName", "mobile", "altMobile", "address"].forEach((key, i) => {
    const input = inputs.find((el) => el.dataset.key === key);
    if (!input) return;
    if (found[i]) { input.value = String(found[i]).slice(0, input.maxLength > 0 ? input.maxLength : 200); input.dataset.auto = input.value; }
    else if (input.dataset.auto && input.value === input.dataset.auto) input.value = ""; // left over from another chassis
  });
  state.textContent = found.some(Boolean) ? " Customer details imported from DOS" : " No buyer details in DOS for this chassis";
}

// Choosing a chassis fills the model
document.addEventListener("change", (e) => {
  if (e.target.dataset.list !== "dos-chassis" && e.target.getAttribute("list") !== "dos-chassis") return;
  const unit = units().find((u) => u.chassis.toUpperCase() === e.target.value.trim().toUpperCase());
  const model = e.target.form?.querySelector('[data-list="dos-models"], [list="dos-models"]');
  if (unit?.model && model) model.value = unit.model;
  importCustomer(e.target.form, e.target.value.trim().toUpperCase(), unit);
});

document.getElementById("exchange-root").prepend(models, chassis, h("p", {}, linkBtn, state), form);
export const disconnectDos = () => auth.currentUser && signOut(auth);

export async function loadModels() {
  linkBtn.hidden = !canWrite("exchange");
  if (canWrite("exchange")) listen();
  try { const s = await getDoc(doc(db, "settings", "models")); if (s.exists() && !auth.currentUser) fill(s.data().names || []); } catch (e) { /* typing still works */ }
}
