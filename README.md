# Instinct Project Hub

A private project tracker. Static app on GitHub Pages, records in Firestore, sign-in with Google.

- `index.html`, `app.css`, `app.js` — the app, no build step. The Firebase SDK loads from gstatic.
- `firebase-config.js` — Firebase web config. A web config is public by design; access is enforced by the Firestore rules, which are kept in the Firebase console.
- `inter-var.woff2` — Inter variable font.

This repository holds code only. No project data is stored here. Every record lives in Firestore and is readable only by the owner's signed-in Google account.
