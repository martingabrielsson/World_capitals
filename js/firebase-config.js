// Klistra in din Firebase-webbkonfiguration här (Firebase Console → Projektinställningar →
// Dina appar → Webbapp → "SDK setup and configuration" → Config).
// Webbkonfigurationen är inte hemlig – skyddet ligger i firestore.rules.
// Lämna som null för att köra utan Firebase (utmaningar via seed-länk).
window.FIREBASE_CONFIG = null;

/* Exempel:
window.FIREBASE_CONFIG = {
  apiKey: "...",
  authDomain: "ditt-projekt.firebaseapp.com",
  projectId: "ditt-projekt",
  storageBucket: "ditt-projekt.firebasestorage.app",
  messagingSenderId: "...",
  appId: "..."
};
*/
