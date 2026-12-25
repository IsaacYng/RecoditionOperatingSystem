import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, terminate, clearIndexedDbPersistence, collection, getDocs, query, limit
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { firebaseConfig, ITEMS_COLLECTION } from "./config.js";

export const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
export const auth = getAuth(app);

/**
 * Reads at most one document to verify the connection.
 * Returns { ok, message }. Never throws.
 */
export async function testConnection() {
  try {
    const snap = await getDocs(query(collection(db, ITEMS_COLLECTION), limit(1)));
    return { ok: true, message: `Connected to Firestore. Items found in test read: ${snap.size}.` };
  } catch (err) {
    if (err && err.code === "permission-denied") {
      return {
        ok: true,
        message: "Connected to Firebase, but Firestore rules block reading. Publish the rules from Part 5 (or use test mode for now)."
      };
    }
    return { ok: false, message: `Connection failed: ${err && err.code ? err.code : err}` };
  }
}

/** Second Firebase app, used only to create team accounts without signing the admin out. */
export function secondaryAuth() {
  return getAuth(initializeApp(firebaseConfig, "secondary-" + Date.now()));
}

// Removes the saved copy from this device at logout (shared phones)
export async function clearCache() {
  try { await terminate(db); await clearIndexedDbPersistence(db); } catch (e) { /* another tab is open */ }
}
