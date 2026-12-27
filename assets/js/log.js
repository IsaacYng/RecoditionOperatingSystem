// Who did what, and when. A failed log never blocks the actual work.
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, auth } from "./firebase.js";
import { session } from "./ui.js";

const NAMES = { exchange: "Exchange", own: "Own stock", ledger: "Ledger", issues: "Complaint", rms_staff: "Team", melas: "Mela" };
export function logActivity(action, col, label) {
  if (!auth.currentUser) return;
  addDoc(collection(db, "activity"), { at: serverTimestamp(), by: auth.currentUser.uid, email: auth.currentUser.email || "", role: session.role,
    action, area: NAMES[col] || col, label: String(label || "").slice(0, 120) }).catch(() => {});
}
