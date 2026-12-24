import { APP_NAME, APP_FULL_NAME, BUSINESS_NAME, ROOT_ADMIN_UID } from "./config.js";
import { auth, db } from "./firebase.js";
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { $, setMsg, session } from "./ui.js";
import { loadDashboard } from "./dashboard.js";
import { loadStock, resetStock } from "./stock.js";
import { loadExchange, resetExchange } from "./exchange.js";
import { loadLedger, resetLedger } from "./ledger.js";
import { loadTeam, resetTeam } from "./team.js";

document.title = APP_NAME + " - " + APP_FULL_NAME;
$("app-name").textContent = APP_NAME;
document.querySelectorAll("[data-business]").forEach((el) => (el.textContent = BUSINESS_NAME));

const SECTIONS = {
  secDashboard: { title: "Dashboard", load: loadDashboard },
  secStock: { title: "Stock", load: loadStock },
  secExchange: { title: "Exchange", load: loadExchange },
  secLedger: { title: "Ledger", load: loadLedger },
  secTeam: { title: "Team", load: loadTeam }
};

function closeDrawer() { $("drawer").classList.remove("open"); $("scrim").hidden = true; }
function show(id) {
  Object.keys(SECTIONS).forEach((k) => ($(k).hidden = k !== id));
  document.querySelectorAll("[data-sec]").forEach((b) => b.classList.toggle("active", b.dataset.sec === id));
  $("page-title").textContent = SECTIONS[id].title;
  closeDrawer();
  SECTIONS[id].load();
}
document.querySelectorAll("[data-sec]").forEach((b) => b.addEventListener("click", () => show(b.dataset.sec)));
$("menu-btn").addEventListener("click", () => { $("drawer").classList.add("open"); $("scrim").hidden = false; });
$("scrim").addEventListener("click", closeDrawer);

/** "admin" | "staff" | null (not a team member, or disabled). The main admin is identified by UID. */
async function loadRole(user) {
  if (user.uid === ROOT_ADMIN_UID) return "admin";
  const snap = await getDoc(doc(db, "rms_staff", user.uid));
  if (!snap.exists() || snap.data().active === false) return null;
  return snap.data().role === "admin" ? "admin" : "staff";
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    session.role = null; session.root = false;
    $("login").hidden = false; $("app").hidden = true;
    resetStock(); resetExchange(); resetLedger(); resetTeam(); closeDrawer();
    return;
  }
  let role = null;
  try { role = await loadRole(user); } catch (e) { role = null; }
  if (!role) {
    await signOut(auth);
    setMsg($("login-msg"), "This account is not an active team member. Ask the admin.", "error");
    return;
  }
  session.role = role;
  session.root = user.uid === ROOT_ADMIN_UID;
  $("nav-team").hidden = role !== "admin";
  $("who").textContent = user.email + " (" + (role === "admin" ? "Admin" : "Staff") + ")";
  $("login").hidden = true; $("app").hidden = false;
  show("secDashboard");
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
$("logout").addEventListener("click", () => signOut(auth));
