// apps-script/Code.gs
// RMS: receives a base64 image from a signed-in staff member, saves it to Google Drive,
// returns a public image URL. No shared secret: the caller's Firebase login token is
// checked against Firestore, so the Firestore security rules decide who may upload.

const PROJECT_ID = "free-fire-daimonds-2e4f1";          // Firebase project ID
const DRIVE_FOLDER_ID = "1rQZng9cHyN-xoh6WUXdzg172464SuFB6";   // Drive folder that receives the photos
const AUTH_COLLECTION = "items";                        // a collection only staff may read (see firestore.rules)
const MAX_BYTES = 1.5 * 1024 * 1024;                    // reject files larger than 1.5 MB
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

function doGet() {
  return jsonResponse({ success: true, message: "Apps Script running (v2 token auth)" });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) throw new Error("Empty request body.");
    const data = JSON.parse(e.postData.contents);

    const code = checkStaff(data.idToken);
    if (code !== 200) throw new Error("Unauthorized (code " + code + ").");
    if (ALLOWED_MIME_TYPES.indexOf(data.mimeType) === -1) throw new Error("Only JPEG, PNG or WebP images are allowed.");
    if (!data.base64 || typeof data.base64 !== "string") throw new Error("Missing image data.");

    const cleanBase64 = data.base64.replace(/^data:[^;]+;base64,/, "");
    const bytes = Utilities.base64Decode(cleanBase64);
    if (bytes.length > MAX_BYTES) throw new Error("File is too large.");

    const safeName = String(data.fileName || "image").replace(/[^a-zA-Z0-9._-]/g, "_").substring(0, 80);
    const blob = Utilities.newBlob(bytes, data.mimeType, Date.now() + "_" + safeName);

    const file = DriveApp.getFolderById(DRIVE_FOLDER_ID).createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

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

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
