import { APP_NAME } from "./config.js";
import { testConnection } from "./firebase.js";

const statusEl = document.getElementById("status");
document.getElementById("app-name").textContent = APP_NAME;

(async function init() {
  statusEl.textContent = "Checking connection...";
  statusEl.className = "status loading";
  const result = await testConnection();
  statusEl.textContent = result.message;
  statusEl.className = "status " + (result.ok ? "ok" : "error");
})();
