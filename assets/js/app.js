import { APP_NAME, APP_FULL_NAME, BUSINESS_NAME } from "./config.js";
import { auth } from "./firebase.js";
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { $, setMsg } from "./ui.js";
import { loadDashboard } from "./dashboard.js";
import { loadStock, resetStock } from "./stock.js";
import { loadExchange, resetExchange } from "./exchange.js";
import { loadLedger, resetLedger } from "./ledger.js";

document.title = APP_NAME + " - " + APP_FULL_NAME;
$("app-name").textContent = APP_NAME;
document.querySelectorAll("[data-business]").forEach((el) => (el.textContent = BUSINESS_NAME));

const SECTIONS = {
  secDashboard: { title: "Dashboard", load: loadDashboard },
  secStock: { title: "Stock", load: loadStock },
  secExchange: { title: "Exchange", load: loadExchange },
  secLedger: { title: "Ledger", load: loadLedger }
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

onAuthStateChanged(auth, (user) => {
  $("login").hidden = !!user;
  $("app").hidden = !user;
  if (user) { $("who").textContent = user.email; show("secDashboard"); }
  else { resetStock(); resetExchange(); resetLedger(); closeDrawer(); }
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
