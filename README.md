# RMS V3 - Recondition Management System

Bikers Phidim / Malik Recondition. Plain HTML, CSS and JavaScript (ES modules) with Firebase (Auth + Firestore) and Google Drive for photos through a Google Apps Script bridge. No build step.

## Structure
- `index.html` - login + app (staff only)
- `assets/js/config.js` - all settings (Firebase config, Apps Script URL)
- `assets/js/firebase.js`, `app.js`, `drive-upload.js` - Firebase, UI logic, photo compress + upload
- `assets/css/style.css`, `assets/img/favicon.svg`

## Setup
1. The photo-upload backend is a Google Apps Script kept in your Google account, not in this repo. Deploy it as a Web app (Execute as: Me, Access: Anyone) and put the web app URL in `assets/js/config.js`. No shared secret is used: Apps Script checks the staff Firebase login token against Firestore, so only people the Firestore rules allow can upload.
2. Firestore rules: only signed-in staff UIDs may read/write `items` (see Firebase Console > Firestore > Rules).
3. Firebase Console > Authentication > Authorized domains: add your site domain.
4. Run locally: `python3 -m http.server 8000`, then open http://localhost:8000 (not by double click).

## Security note
The Firebase web config is public by design; data is protected by Firestore rules. The repository holds no secrets, so it is safe to keep public (GitHub Pages is free for public repos). Photos are stored in Drive as "anyone with the link", so treat photo links as public.

## Sections (V3)
Drawer menu: Dashboard (counts), Team (admin only: create staff/admin accounts inside the app), Stock, Exchange (brand, model, make year, reg no, valuation, blue book), Ledger (add/edit entries + printable statement and CSV).
Firestore collections: `items`, `exchange`, `ledger` plus `rms_staff` for the team (rules reference: `firebase/firestore.rules`).

## Roadmap
Payment links to stock, blue book tracking, documents, activity log, trash, backup.
