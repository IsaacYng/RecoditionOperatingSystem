import { APP_NAME, APP_FULL_NAME, BUSINESS_NAME, ROOT_ADMIN_UID } from "./config.js";
import { auth, db, clearCache } from "./firebase.js";
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { $, setMsg, session, ROLES, canSee, icon } from "./ui.js";
import { loadIssues, resetIssues } from "./issues.js";
import { loadReports, watchIssues, stopWatch } from "./tools.js";
import { loadOwn, resetOwn } from "./own.js";
import "./dropdown.js";
import "./shell.js";
import "./password.js";
import { startLive, stopLive } from "./live.js";
import { disconnectDos } from "./models.js";
import { loadFollow, watchFollow, stopFollow } from "./follow.js";
import { loadMonthly, loadActivity, loadTax } from "./extras.js";
import { loadImport } from "./import.js";
import { loadMelaPage, watchMelas, stopMelas } from "./mela.js";
import { loadDashboard } from "./dashboard.js";
import { loadStock, resetStock } from "./stock.js";
import { loadExchange, resetExchange } from "./exchange.js";
import { loadStorage } from "./storage.js";
import "./nav.js";
import { loadLedger, resetLedger } from "./ledger.js";
import { loadTeam, resetTeam } from "./team.js";

document.title = APP_NAME + " - " + APP_FULL_NAME;
$("app-name").textContent = APP_NAME;
document.querySelectorAll("[data-business]").forEach((el) => (el.textContent = BUSINESS_NAME));

const SECTIONS = {
  secDashboard: { title: "Dashboard", load: loadDashboard },
  secStock: { title: "Stock", load: loadStock },
  secOwn: { title: "Own Stock", load: loadOwn },
  secStorage: { title: "Storage", load: loadStorage },
  secExchange: { title: "Showroom Exchange", load: loadExchange },
  secLedger: { title: "Ledger", load: loadLedger },
  secIssues: { title: "Complaints", load: loadIssues },
  secFollow: { title: "Follow-up", load: loadFollow },
  secReports: { title: "Reports", load: () => { loadReports(); loadMonthly(); loadTax(); } },
  secActivity: { title: "Activity", load: loadActivity },
  secImport: { title: "Bulk Import", load: loadImport },
  secMela: { title: "Mela", load: loadMelaPage },
  secTeam: { title: "Team", load: loadTeam }
};

document.addEventListener("rms-reload", () => { const id = Object.keys(SECTIONS).find((k) => !$(k).hidden); if (id) SECTIONS[id].load(); });
function closeDrawer() { $("drawer").classList.remove("open"); $("scrim").hidden = true; }
function show(id) {
  Object.keys(SECTIONS).forEach((k) => ($(k).hidden = k !== id));
  document.querySelectorAll("[data-sec]").forEach((b) => b.classList.toggle("active", b.dataset.sec === id));
  $("page-title").textContent = SECTIONS[id].title;
  closeDrawer();
  document.querySelector("#app .container").scrollTop = 0;
  try { sessionStorage.setItem("rms-page", id); } catch (e) { /* storage blocked */ }
  SECTIONS[id].load();
}
document.querySelectorAll("[data-sec]").forEach((b) => b.prepend(icon(b.dataset.sec)));
document.querySelectorAll("[data-sec]").forEach((b) => b.addEventListener("click", () => show(b.dataset.sec)));
$("menu-btn").addEventListener("click", () => { $("drawer").classList.add("open"); $("scrim").hidden = false; });
$("scrim").addEventListener("click", closeDrawer);

/** "admin" | "staff" | null (not a team member, or disabled). The main admin is identified by UID. */
async function loadRole(user) {
  if (user.uid === ROOT_ADMIN_UID) return "admin";
  const snap = await getDoc(doc(db, "rms_staff", user.uid));
  if (!snap.exists()) throw new Error("This login has no team record. Admin: create it again, or add rms_staff/" + user.uid + " in Firestore.");
  if (snap.data().active === false) throw new Error("This account is disabled. Ask the admin.");
  const r = snap.data().role;
  return ROLES[r] ? r : "viewer"; // old "staff" accounts stay read-only until admin sets a role
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    session.role = null; session.root = false;
    $("login").hidden = false; $("app").hidden = true;
    resetStock(); resetExchange(); resetLedger(); resetTeam(); resetIssues(); resetOwn(); stopWatch(); stopLive(); stopFollow(); stopMelas(); disconnectDos(); closeDrawer();
    return;
  }
  let role = null;
  let why = "This account is not an active team member. Ask the admin.";
  try { role = await loadRole(user); }
  catch (e) {
    why = e.code === "permission-denied" ? "Firestore rules blocked this login. Admin: publish the latest firestore.rules." : e.code ? "Could not check this account: " + e.code : e.message;
  }
  if (!role) {
    await signOut(auth);
    setMsg($("login-msg"), why, "error");
    return;
  }
  session.role = role;
  session.root = user.uid === ROOT_ADMIN_UID;
  document.querySelectorAll("[data-sec]").forEach((b) => b.classList.toggle("locked", !canSee(b.dataset.sec)));
  $("who").textContent = user.email + " (" + ROLES[role] + ")";
  $("login").hidden = true; $("app").hidden = false;
  let last = null;
  try { last = sessionStorage.getItem("rms-page"); } catch (e) { /* storage blocked */ }
  show(SECTIONS[last] ? last : "secDashboard");
  watchIssues();
  watchFollow();
  watchMelas(() => { const k = Object.keys(SECTIONS).find((s) => !$(s).hidden); if (k === "secExchange" || k === "secLedger") SECTIONS[k].load(); });
  startLive(() => { const open = Object.keys(SECTIONS).find((k) => !$(k).hidden); if (open) SECTIONS[open].load(); });
});

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  setMsg($("login-msg"), "Logging in...", "loading");
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
    $("password").value = "";
    setMsg($("login-msg"), "");
  } catch (err) { setMsg($("login-msg"), "Login failed: " + (err.code || err.message), "error"); }
});
$("forgot").addEventListener("click", async () => {
  const email = $("email").value.trim();
  if (!email) return setMsg($("login-msg"), "Type your email first, then tap Forgot password.", "error");
  try { await sendPasswordResetEmail(auth, email); setMsg($("login-msg"), "Password reset email sent. Check your inbox.", "ok"); }
  catch (err) { setMsg($("login-msg"), "Could not send reset email: " + (err.code || err.message), "error"); }
});
$("logout").addEventListener("click", async () => {
  await disconnectDos();
  await signOut(auth);
  await clearCache();
  try { sessionStorage.removeItem("rms-page"); } catch (e) { /* storage blocked */ }
  location.reload();
});
