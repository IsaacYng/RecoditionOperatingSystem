// apps-script/Code.gs
// RMS photos: saved PRIVATE in Google Drive. Upload and view both need a signed-in RMS account.
// No shared secret: the caller's Firebase login token is checked against Firestore.

const PROJECT_ID = "free-fire-daimonds-2e4f1";          // Firebase project ID
const DRIVE_FOLDER_ID = "1rQZng9cHyN-xoh6WUXdzg172464SuFB6";   // Drive folder that receives the photos
const AUTH_COLLECTION = "exchange";                     // every RMS role may read this (see firestore.rules)
const ROOT_UID = "YRiDHgwcjOdfzttlmJOG4xbk6Qo2";         // owner account, same as in firestore.rules
const UPLOAD_ROLES = ["admin", "showroom", "recondition"]; // viewer can only look
const MAX_BYTES = 8 * 1024 * 1024;                      // reject files larger than 8 MB
const EXTENSIONS = {                                    // allowed file types
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf", "text/csv": "csv", "text/plain": "txt",
  "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx"
};

function doGet() {
  return jsonResponse({ success: true, message: "Apps Script running (v5 private files, PDF and Excel)" });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) throw new Error("Empty request body.");
    const data = JSON.parse(e.postData.contents);

    const code = checkStaff(data.idToken);
    if (code !== 200) throw new Error("Unauthorized (code " + code + ").");
    if (data.action === "view") return viewPhoto(String(data.fileId || ""));
    if (data.action === "usage") {
      const files = DriveApp.getFolderById(DRIVE_FOLDER_ID).getFiles();
      let count = 0, folder = 0;
      while (files.hasNext()) { folder += files.next().getSize(); count++; }
      return jsonResponse({ success: true, used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit(), files: count, folder: folder });
    }
    // anyone signed in as staff may send a blue book PDF for approval, nothing else
    const blueBook = !data.action && data.mimeType === "application/pdf" && String(data.fileName || "").indexOf("Blue book - ") === 0;
    if (!blueBook && !canUpload(data.idToken)) throw new Error("Unauthorized: your role cannot upload.");
    if (data.action === "trash") return trashFile(String(data.fileId || ""));
    if (!EXTENSIONS[data.mimeType]) throw new Error("This file type is not allowed.");
    if (!data.base64 || typeof data.base64 !== "string") throw new Error("Missing file data.");

    const cleanBase64 = data.base64.replace(/^data:[^;]+;base64,/, "");
    const bytes = Utilities.base64Decode(cleanBase64);
    if (bytes.length > MAX_BYTES) throw new Error("File is too large.");

    // "Customer name - Registration no. (date time).jpg", Nepali letters are kept
    const base = String(data.fileName || "image").replace(/\.jpg$/i, "").replace(/[\\\/:*?"<>|\x00-\x1f]+/g, "-").substring(0, 100);
    const stamp = Utilities.formatDate(new Date(), "Asia/Kathmandu", "yyyy-MM-dd HHmmss");
    const blob = Utilities.newBlob(bytes, data.mimeType, base + " (" + stamp + ")." + EXTENSIONS[data.mimeType]);

    const file = DriveApp.getFolderById(DRIVE_FOLDER_ID).createFile(blob);

    const fileId = file.getId();
    return jsonResponse({
      success: true,
      fileId: fileId,
      imageUrl: "https://lh3.googleusercontent.com/d/" + fileId + "=w1000"
    });
  } catch (err) {
    return jsonResponse({ success: false, error: String(err && err.message ? err.message : err) });
  }
}

/** Returns 200 only if Firestore lets this Firebase ID token read the staff-only collection (0 = no token). */
function checkStaff(idToken) {
  if (!idToken || typeof idToken !== "string" || idToken.length > 4096) return 0;
  const url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID +
    "/databases/(default)/documents/" + AUTH_COLLECTION + "?pageSize=1";
  const res = UrlFetchApp.fetch(url, {
    method: "get",
    headers: { Authorization: "Bearer " + idToken },
    muteHttpExceptions: true
  });
  return res.getResponseCode();
}

/** Call only after checkStaff returned 200, which proves the token is genuine. */
function canUpload(idToken) {
  const part = idToken.split(".")[1];
  const padded = part + "===".slice((part.length + 3) % 4);
  const uid = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString()).user_id;
  if (uid === ROOT_UID) return true;
  const res = UrlFetchApp.fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT_ID +
    "/databases/(default)/documents/rms_staff/" + encodeURIComponent(uid),
    { headers: { Authorization: "Bearer " + idToken }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return false;
  const fields = JSON.parse(res.getContentText()).fields || {};
  const active = !fields.active || fields.active.booleanValue !== false;
  return active && !!fields.role && UPLOAD_ROLES.indexOf(fields.role.stringValue) !== -1;
}

/** Returns a file only if it is inside the RMS folder, so nothing else in Drive can be touched. */
function rmsFile(fileId) {
  let file;
  try { file = DriveApp.getFileById(fileId); } catch (e) { throw new Error("NOT_FOUND"); }
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === DRIVE_FOLDER_ID) return file;
  throw new Error("NOT_FOUND");
}

function trashFile(fileId) {
  rmsFile(fileId).setTrashed(true);
  return jsonResponse({ success: true });
}

/** Sends one photo to a signed-in user. */
function viewPhoto(fileId) {
  const file = rmsFile(fileId);
  if (file.isTrashed()) throw new Error("TRASHED");
  const blob = file.getBlob();
  return jsonResponse({ success: true, mimeType: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) });
}

/** Run ONCE from the editor, after the new app is live: closes the public link of old photos. */
function makeOldPhotosPrivate() {
  const files = DriveApp.getFolderById(DRIVE_FOLDER_ID).getFiles();
  let n = 0;
  while (files.hasNext()) {
    files.next().setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    n++;
  }
  Logger.log(n + " photos are now private.");
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===== Weekly backup and morning reminder =====
 * Run setupTriggers() ONCE from the editor. The Google account of this script must be a member
 * of the Firebase project, and appsscript.json must list the scopes given with the app. */
const BACKUP_COLLECTIONS = ["exchange", "own", "ledger", "issues", "rms_staff", "activity", "melas"];
const BACKUP_FOLDER_NAME = "RMS Backups";
const KEEP_BACKUPS = 12;
const REMINDER_EMAILS = "";   // e.g. "a@gmail.com,b@gmail.com" (empty = this script's own account)

function setupTriggers() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("weeklyBackup").timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(20).inTimezone("Asia/Kathmandu").create();
  ScriptApp.newTrigger("morningReminder").timeBased().everyDays(1).atHour(7).inTimezone("Asia/Kathmandu").create();
}

function readCollection(name) {
  const rows = [];
  let token = "";
  do {
    const res = UrlFetchApp.fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents/" + name +
      "?pageSize=300" + (token ? "&pageToken=" + encodeURIComponent(token) : ""), { headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error("Cannot read " + name + " (code " + res.getResponseCode() + "): " + res.getContentText().slice(0, 300));
    const page = JSON.parse(res.getContentText());
    (page.documents || []).forEach((d) => {
      const row = { id: d.name.split("/").pop() };
      Object.keys(d.fields || {}).forEach((k) => (row[k] = plain(d.fields[k])));
      rows.push(row);
    });
    token = page.nextPageToken || "";
  } while (token);
  return rows;
}

function plain(v) {
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(plain);
  if ("mapValue" in v) { const o = {}; Object.keys(v.mapValue.fields || {}).forEach((k) => (o[k] = plain(v.mapValue.fields[k]))); return o; }
  if ("integerValue" in v) return Number(v.integerValue);
  if ("nullValue" in v) return "";
  return v[Object.keys(v)[0]];
}

function weeklyBackup() {
  const data = BACKUP_COLLECTIONS.map((name) => [name, readCollection(name)]);
  const found = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  const folder = found.hasNext() ? found.next() : DriveApp.createFolder(BACKUP_FOLDER_NAME);
  const book = SpreadsheetApp.create("RMS backup " + Utilities.formatDate(new Date(), "Asia/Kathmandu", "yyyy-MM-dd HHmm"));
  data.forEach(([name, rows], i) => {
    const sheet = i ? book.insertSheet(name) : book.getSheets()[0].setName(name);
    if (!rows.length) return;
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const cell = (x) => {
      let s = x === undefined ? "" : typeof x === "object" ? JSON.stringify(x) : String(x);
      if (/^[=+\-@]/.test(s)) s = "'" + s;   // never let typed text run as a formula
      return s.slice(0, 49000);
    };
    sheet.getRange(1, 1, rows.length + 1, keys.length).setNumberFormat("@").setValues([keys, ...rows.map((r) => keys.map((k) => cell(r[k])))]);
  });
  DriveApp.getFileById(book.getId()).moveTo(folder);
  const files = [];
  const all = folder.getFiles();
  while (all.hasNext()) files.push(all.next());
  files.sort((a, b) => b.getDateCreated() - a.getDateCreated()).slice(KEEP_BACKUPS).forEach((f) => f.setTrashed(true));
}

function morningReminder() {
  const today = Utilities.formatDate(new Date(), "Asia/Kathmandu", "yyyy-MM-dd");
  const due = [...readCollection("exchange"), ...readCollection("own")]
    .filter((b) => b.ownership === "no" && b.followUpDate && b.followUpDate <= today);
  if (!due.length) return;
  const lines = due.map((b) => (b.customerName || b.sellerName || "-") + " | " + (b.mobile || "-") + " | " + b.brand + " " + b.modelName + " (" + b.regNo + ")" +
    " | date " + b.followUpDate + (b.followUpRemarks ? " | " + b.followUpRemarks : ""));
  MailApp.sendEmail(REMINDER_EMAILS || Session.getEffectiveUser().getEmail(), "RMS: " + due.length + " naamsari follow-up " + today, lines.join("\n"));
}
