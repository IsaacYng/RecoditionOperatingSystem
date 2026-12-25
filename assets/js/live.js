// Real time: when anyone changes RMS data, refresh the page that is open
import { collection, onSnapshot } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { canSee } from "./ui.js";

let stops = [], timer = null;
export function startLive(refresh) {
  stopLive();
  const sources = [["exchange", "secExchange"], ["ledger", "secLedger"], ["items", "secStock"], ["own", "secOwn"], ["issues", "secIssues"]];
  const later = () => {
    clearTimeout(timer);
    // wait while a popup or menu is open, so nothing is pulled from under the user
    timer = setTimeout(() => (document.querySelector(".modal:not([hidden]), #menu, #dd") ? later() : refresh()), 700);
  };
  stops = sources.filter(([, sec]) => canSee(sec)).map(([col]) => {
    let first = true;
    return onSnapshot(collection(db, col), (s) => { if (first) first = false; else if (!s.metadata.hasPendingWrites) later(); }, () => {});
  });
}
export function stopLive() { clearTimeout(timer); stops.forEach((s) => s()); stops = []; }
