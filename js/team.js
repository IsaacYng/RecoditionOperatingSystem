import { logActivity } from "./log.js";
import { collection, getDocs, doc, setDoc, updateDoc, deleteDoc, serverTimestamp, query, orderBy } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { createUserWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth, db, secondaryAuth } from "./firebase.js";
import { ask } from "./dialog.js";
import { h, btn, setMsg, session, ROLES, skeleton } from "./ui.js";

const msg = h("div", { class: "status", hidden: true });
const list = h("div", { class: "panel" });
const name = h("input", { type: "text", maxlength: 60, required: true });
const email = h("input", { type: "email", required: true, autocomplete: "off" });
const pass = h("input", { type: "password", minlength: 8, required: true, autocomplete: "new-password" });
const roleSelect = (value) => {
  const el = h("select", {}, Object.entries(ROLES).map(([v, l]) => h("option", { value: v, disabled: v === "admin" && !session.root }, l)));
  el.value = ROLES[value] ? value : "viewer";
  return el;
};
let role = h("select", {});
const save = h("button", { class: "btn", type: "submit" }, "Create account");
const form = h("form", { class: "panel" },
  h("h3", {}, "Add team member"),
  h("label", {}, "Name", name), h("label", {}, "Email", email),
  h("label", {}, "Temporary password (8+ characters)", pass), h("label", {}, "Role", role),
  h("p", {}, save));

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = name.value.trim(), em = email.value.trim().toLowerCase(), pw = pass.value;
  if (!n) return setMsg(msg, "Name is required.", "error");
  if (pw.length < 8) return setMsg(msg, "Password must be 8+ characters.", "error");
  save.disabled = true;
  setMsg(msg, "Creating account...", "loading");
  let uid = null;
  try {
    const sec = secondaryAuth();
    const cred = await createUserWithEmailAndPassword(sec, em, pw);
    uid = cred.user.uid;
    await signOut(sec);
    await setDoc(doc(db, "rms_staff", uid), { name: n, email: em, role: role.value, active: true, createdAt: serverTimestamp(), createdBy: auth.currentUser.uid });
    form.reset();
    setMsg(msg, "Account created. Share the email and temporary password with " + n + ".", "ok");
    await load();
  } catch (err) {
    const text = err.code === "auth/email-already-in-use"
      ? "This email already has an account in this Firebase project. Use another email."
      : uid ? "Login was created but the team record failed (" + (err.code || err.message) + "). Check the Firestore rules."
      : "Could not create: " + (err.code || err.message);
    setMsg(msg, text, "error");
  } finally { save.disabled = false; }
});

function row(id, p) {
  const off = p.active === false, isAdmin = p.role === "admin";
  const acts = h("div", { class: "row-actions" });
  const boss = session.role === "admin";
  if (boss && id !== auth.currentUser.uid && (session.root || !isAdmin)) {
    const pick = roleSelect(p.role);
    pick.addEventListener("change", async () => {
      try { await updateDoc(doc(db, "rms_staff", id), { role: pick.value, updatedAt: serverTimestamp() }); logActivity("role set to " + pick.value, "rms_staff", p.email || p.name); await load(); }
      catch (err) { setMsg(msg, "Could not change role: " + (err.code || err.message), "error"); }
    });
    acts.append(pick);
    acts.append(btn(off ? "Enable" : "Disable", "", async () => {
      try { await updateDoc(doc(db, "rms_staff", id), { active: off, updatedAt: serverTimestamp() }); await load(); }
      catch (err) { setMsg(msg, "Could not update: " + (err.code || err.message), "error"); }
    }));
  }
  if (boss && id !== auth.currentUser.uid && (session.root || !isAdmin)) acts.append(btn("Delete account", "danger", async () => {
    if (!(await ask({ title: "Delete this account?", text: (p.name || p.email) + " will lose all access. To use the same email again, also delete it in Firebase Console > Authentication.", ok: "Delete", danger: true }))) return;
    try { await deleteDoc(doc(db, "rms_staff", id)); logActivity("account deleted", "rms_staff", p.email || p.name); await load(); }
    catch (err) { setMsg(msg, "Could not delete: " + (err.code || err.message), "error"); }
  }));
  if (boss) acts.append(btn("Reset password", "", async () => {
    try { await sendPasswordResetEmail(auth, p.email); setMsg(msg, "Password reset email sent to " + p.email + ".", "ok"); }
    catch (err) { setMsg(msg, "Could not send: " + (err.code || err.message), "error"); }
  }));
  return h("div", { class: "row" },
    h("div", { class: "info" }, h("strong", {}, p.name || p.email), h("div", { class: "muted" }, p.email + " \u00b7 " + (ROLES[p.role] || "Viewer") + (off ? " \u00b7 disabled" : ""))),
    acts);
}

async function load() {
  if (!list.childElementCount) list.replaceChildren(skeleton());
  form.hidden = session.role !== "admin";
  const fresh = roleSelect("viewer");
  role.replaceChildren(...fresh.children);
  role.value = "viewer";
  try {
    const snap = await getDocs(query(collection(db, "rms_staff"), orderBy("createdAt", "desc")));
    list.replaceChildren(h("h3", {}, "Team (" + snap.size + ")"),
      h("div", { class: "muted" }, "The main admin is set in the Firestore rules and cannot be disabled here."));
    snap.forEach((d) => list.append(row(d.id, d.data())));
  } catch (err) { setMsg(msg, "Could not load team: " + (err.code || err.message), "error"); }
}

document.getElementById("team-root").append(form, msg, list);
export const loadTeam = () => load();
export const resetTeam = () => { list.replaceChildren(); form.reset(); setMsg(msg, ""); };
