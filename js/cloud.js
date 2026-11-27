// Firebase-lager (Auth anonym + Firestore). Om js/firebase-config.js saknar konfiguration
// är Cloud.enabled = false och spelet fungerar som tidigare (utmaning via länk med seed).

const SDK = "https://www.gstatic.com/firebasejs/10.14.1/";
const Cloud = { enabled: false, settled: false, uid: null };
window.Cloud = Cloud;

const cfg = window.FIREBASE_CONFIG;
if (cfg && cfg.apiKey) {
  try {
    // SDK laddas först när konfiguration finns (och bara då)
    const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([
      import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js"),
    ]);
    const { getFirestore, doc, getDoc, setDoc, collection, query, orderBy, limit, onSnapshot, serverTimestamp } = fs;
    const app = initializeApp(cfg);
    const auth = getAuth(app);
    const db = getFirestore(app);
    let userPromise = null;

    const ensureUser = () => {
      userPromise ||= signInAnonymously(auth).then((c) => (Cloud.uid = c.user.uid));
      return userPromise;
    };
    const resultsPath = (ref) => (ref.kind === "daily" ? ["daily", ref.id, "results"] : ["challenges", ref.id, "results"]);
    const randomId = () => {
      const b = crypto.getRandomValues(new Uint8Array(8));
      return Array.from(b, (x) => (x % 36).toString(36)).join("");
    };

    Cloud.enabled = true;
    Cloud.ensureUser = ensureUser;

    Cloud.getChallenge = async (id) => {
      await ensureUser();
      const s = await getDoc(doc(db, "challenges", id));
      return s.exists() ? s.data() : null;
    };

    Cloud.createChallenge = async ({ seed, region, mode, n }, name) => {
      const uid = await ensureUser();
      const id = randomId();
      await setDoc(doc(db, "challenges", id), {
        seed, region, mode, n, name: name || "", createdBy: uid, createdAt: serverTimestamp(),
      });
      return id;
    };

    Cloud.submitResult = async (ref, { name, score, details }) => {
      const uid = await ensureUser();
      await setDoc(doc(db, ...resultsPath(ref), uid), {
        name: name || "", score, details, createdAt: serverTimestamp(),
      });
    };

    Cloud.getMyResult = async (ref) => {
      const uid = await ensureUser();
      const s = await getDoc(doc(db, ...resultsPath(ref), uid));
      return s.exists() ? s.data() : null;
    };

    // Live-ställning, sorterad på poäng. Returnerar en avprenumerationsfunktion.
    Cloud.watchBoard = (ref, cb, onError) => {
      let unsub = () => {};
      let cancelled = false;
      ensureUser().then(() => {
        if (cancelled) return;
        const q = query(collection(db, ...resultsPath(ref)), orderBy("score", "desc"), limit(ref.kind === "daily" ? 10 : 20));
        unsub = onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))), onError);
      }).catch(onError);
      return () => { cancelled = true; unsub(); };
    };
  } catch (e) {
    console.warn("Firebase kunde inte startas:", e);
    Cloud.enabled = false;
  }
}
Cloud.settled = true;
window.dispatchEvent(new Event("cloud-ready"));
