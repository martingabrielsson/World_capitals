// Firebase-lager (Auth anonym + Firestore). Om js/firebase-config.js saknar konfiguration
// är Cloud.enabled = false och spelet fungerar som tidigare (utmaning via länk med seed).

const SDK = "https://www.gstatic.com/firebasejs/10.14.1/";
const Cloud = { enabled: false, settled: false, uid: null };
window.Cloud = Cloud;

const cfg = window.FIREBASE_CONFIG;
if (cfg && cfg.apiKey) {
  try {
    // SDK laddas först när konfiguration finns (och bara då)
    const [{ initializeApp }, authMod, fs] = await Promise.all([
      import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js"),
    ]);
    const { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, where, documentId, collection, query, orderBy, limit, onSnapshot, serverTimestamp } = fs;
    const { getAuth, signInAnonymously, GoogleAuthProvider, linkWithPopup, signInWithCredential, signOut, deleteUser, reauthenticateWithPopup,
      EmailAuthProvider, linkWithCredential, signInWithEmailAndPassword, sendPasswordResetEmail, reauthenticateWithCredential } = authMod;
    const app = initializeApp(cfg);
    const auth = getAuth(app);
    const db = getFirestore(app);
    let userPromise = null;

    // Använder befintlig inloggad användare (anonym eller Google). Skapar bara en anonym om ingen finns.
    const ensureUser = () => {
      userPromise ||= (async () => {
        await auth.authStateReady();
        const u = auth.currentUser || (await signInAnonymously(auth)).user;
        return (Cloud.uid = u.uid);
      })();
      return userPromise;
    };
    const userInfo = (u) => ({ signedIn: !!u && !u.isAnonymous, name: (u && (u.displayName || u.email)) || "", uid: u ? u.uid : null });
    const resultsPath = (ref) => (ref.kind === "daily" ? ["daily", ref.id, "results"]
      : ref.kind === "board" ? ["boards", ref.id, "entries"] : ["challenges", ref.id, "results"]);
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
    Cloud.watchBoard = (ref, cb, onError, opts = {}) => {
      let unsub = () => {};
      let cancelled = false;
      ensureUser().then(() => {
        if (cancelled) return;
        const col = collection(db, ...resultsPath(ref));
        // kompisfilter: hämta bara dessa spelares poster (högst 30) och sortera här
        const q = opts.uids && opts.uids.length
          ? query(col, where(documentId(), "in", opts.uids.slice(0, 30)))
          : query(col, orderBy("score", "desc"), limit(ref.kind === "daily" ? 10 : 20));
        unsub = onSnapshot(q, (snap) => {
          const rows = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
          if (opts.uids && opts.uids.length) rows.sort((a, b) => (b.score || 0) - (a.score || 0));
          cb(rows);
        }, onError);
      }).catch(onError);
      return () => { cancelled = true; unsub(); };
    };

    // Topplista (överlevnad/tidsrace): en bästa poäng per spelare. Skriver bara om poängen är bättre.
    Cloud.submitBoardScore = async (boardId, name, score) => {
      const uid = await ensureUser();
      const ref = doc(db, "boards", boardId, "entries", uid);
      const snap = await getDoc(ref);
      const prev = snap.exists() ? snap.data().score : 0;
      if (snap.exists() && prev >= score) return { updated: false, best: prev };
      await setDoc(ref, { name: name || "", score, updatedAt: serverTimestamp() });
      return { updated: true, best: score };
    };

    /* ----- Kompisar (kräver Google-inloggning) ----- */
    // Publikt visningsnamn, så att en inbjuden kan se vem som bjuder in
    Cloud.setPublicName = async (name) => {
      const uid = await ensureUser();
      await setDoc(doc(db, "publicProfiles", uid), { name: String(name || "").slice(0, 20), updatedAt: serverTimestamp() });
    };
    Cloud.getPublicName = async (uid) => {
      await ensureUser();
      const s = await getDoc(doc(db, "publicProfiles", uid));
      return s.exists() ? s.data().name || "Spelare" : null;
    };
    // Kompisskap = ett dokument med båda uid:n (sorterade), så båda ser det utan någon server
    Cloud.addFriend = async (otherUid) => {
      const me = await ensureUser();
      if (me === otherUid) throw new Error("self");
      const u = me < otherUid ? [me, otherUid] : [otherUid, me];
      await setDoc(doc(db, "friendLinks", `${u[0]}_${u[1]}`), { u, createdAt: serverTimestamp() });
    };
    Cloud.listFriends = async () => {
      const me = await ensureUser();
      const snap = await getDocs(query(collection(db, "friendLinks"), where("u", "array-contains", me)));
      return Promise.all(snap.docs.map(async (d) => {
        const other = d.data().u.find((x) => x !== me);
        let name = "";
        try { const p = await getDoc(doc(db, "publicProfiles", other)); name = p.exists() ? p.data().name : ""; } catch { /* namn saknas */ }
        return { uid: other, name, pid: d.id };
      }));
    };
    Cloud.removeFriend = async (pid) => {
      await ensureUser();
      await deleteDoc(doc(db, "friendLinks", pid));
    };

    /* ----- Konto + synkad statistik ----- */
    // Återställer en tidigare inloggning utan att skapa någon ny anonym användare.
    Cloud.restoreUser = async () => {
      await auth.authStateReady();
      if (auth.currentUser) { Cloud.uid = auth.currentUser.uid; userPromise = Promise.resolve(Cloud.uid); }
      return userInfo(auth.currentUser);
    };

    // Kopplar Google till det anonyma kontot (behåller uid och alla resultat). Finns Google-kontot
    // redan kopplat på en annan enhet loggar vi in på det kontot istället.
    Cloud.signInGoogle = async () => {
      await ensureUser();
      const provider = new GoogleAuthProvider();
      try {
        await linkWithPopup(auth.currentUser, provider);
      } catch (e) {
        if (e.code === "auth/credential-already-in-use") {
          const cred = GoogleAuthProvider.credentialFromError(e);
          if (!cred) throw e;
          await signInWithCredential(auth, cred);
        } else if (e.code !== "auth/provider-already-linked") throw e;
      }
      Cloud.uid = auth.currentUser.uid;
      userPromise = Promise.resolve(Cloud.uid);
      return userInfo(auth.currentUser);
    };

    // E-post + lösenord. Nytt konto kopplas till det anonyma kontot (behåller uid och resultat);
    // inloggning på ett befintligt konto byter till det kontots uid.
    Cloud.signUpEmail = async (email, password) => {
      await ensureUser();
      await linkWithCredential(auth.currentUser, EmailAuthProvider.credential(email, password));
      Cloud.uid = auth.currentUser.uid;
      userPromise = Promise.resolve(Cloud.uid);
      return userInfo(auth.currentUser);
    };
    Cloud.signInEmail = async (email, password) => {
      await ensureUser();
      await signInWithEmailAndPassword(auth, email, password);
      Cloud.uid = auth.currentUser.uid;
      userPromise = Promise.resolve(Cloud.uid);
      return userInfo(auth.currentUser);
    };
    Cloud.resetPassword = (email) => sendPasswordResetEmail(auth, email);

    Cloud.signOutUser = async () => {
      await signOut(auth);
      userPromise = null;
      Cloud.uid = null;
    };

    // Hela spelarprofilen: namn, repetitionsstatistik, rekord och historik
    Cloud.loadProfile = async () => {
      const uid = await ensureUser();
      const s = await getDoc(doc(db, "users", uid));
      return s.exists() ? s.data() : {};
    };

    Cloud.saveProfile = async ({ stats, name, nameAt, bests, history, boards }) => {
      const uid = await ensureUser();
      await setDoc(doc(db, "users", uid), {
        stats, bests, history, boards: boards || [], name: String(name || "").slice(0, 20), nameAt: Number(nameAt) || 0,
        updatedAt: serverTimestamp(),
      });
    };

    // Raderar det som tillhör mig: profil, topplisteposter och resultat i utmaningar/dagens utmaning.
    // (Duellrum är tillfälliga och rensas inte härifrån.)
    Cloud.deleteMyData = async (refs, weekBoards = []) => {
      const uid = await ensureUser();
      const ops = [];
      for (const m of ["survival", "race", "pin", "choice", "country"]) {
        for (const r of ["world", "europa", "asien", "afrika", "nordamerika", "sydamerika", "oceanien"]) {
          ops.push(deleteDoc(doc(db, "boards", `${m}-${r}`, "entries", uid)));
        }
      }
      for (const b of ["euchoice-europa", "usa-world", "landskap-world", "stader-world"]) {
        ops.push(deleteDoc(doc(db, "boards", b, "entries", uid)));
      }
      for (const id of weekBoards) ops.push(deleteDoc(doc(db, "boards", String(id), "entries", uid)));
      for (const ref of refs || []) {
        if (ref && ref.k === "c") ops.push(deleteDoc(doc(db, "challenges", String(ref.id), "results", uid)));
        if (ref && ref.k === "d") ops.push(deleteDoc(doc(db, "daily", String(ref.id), "results", uid)));
      }
      ops.push(deleteDoc(doc(db, "publicProfiles", uid)));
      try {
        const fl = await getDocs(query(collection(db, "friendLinks"), where("u", "array-contains", uid)));
        fl.docs.forEach((d) => ops.push(deleteDoc(d.ref)));
      } catch { /* inga kompisskap */ }
      const results = await Promise.allSettled(ops);
      // profildokumentet finns bara för inloggade; anonyma får avslag, vilket är väntat
      await deleteDoc(doc(db, "users", uid)).catch(() => {});
      const failed = results.filter((r) => r.status === "rejected").length;
      if (failed) throw new Error(`${failed} poster kunde inte raderas`);
    };

    // Raderar själva inloggningskontot (Google kan kräva en ny inloggning först)
    Cloud.deleteAuthUser = async () => {
      const u = auth.currentUser;
      if (!u) return;
      try {
        await deleteUser(u);
      } catch (e) {
        if (e.code !== "auth/requires-recent-login") throw e;
        if (u.providerData.some((p) => p.providerId === "password")) {
          const pw = window.prompt("För att radera kontot, skriv ditt lösenord:");
          if (!pw) throw e;
          await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, pw));
        } else await reauthenticateWithPopup(u, new GoogleAuthProvider());
        await deleteUser(u);
      }
      userPromise = null;
      Cloud.uid = null;
    };

    /* ----- Realtidsduell: rum + svar ----- */
    const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const roomCode = () => {
      const b = crypto.getRandomValues(new Uint8Array(5));
      return Array.from(b, (x) => ROOM_ALPHABET[x % ROOM_ALPHABET.length]).join("");
    };

    Cloud.createRoom = async ({ seed, region, mode, n }, name) => {
      const uid = await ensureUser();
      let lastErr;
      for (let k = 0; k < 5; k++) { // ny kod om den redan finns
        const code = roomCode();
        try {
          await setDoc(doc(db, "rooms", code), {
            seed, region, mode, n, hostUid: uid, hostName: name, players: { [uid]: name },
            status: "waiting", createdAt: serverTimestamp(),
          });
          return code;
        } catch (e) { lastErr = e; }
      }
      throw lastErr;
    };

    // Går med i ett rum (upp till ROOM_MAX spelare). Returnerar { room, role } eller kastar
    // "not-found", "full" eller "started" (spelet har redan börjat).
    Cloud.ROOM_MAX = 5;
    Cloud.joinRoom = async (code, name) => {
      const uid = await ensureUser();
      const ref = doc(db, "rooms", code);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error("not-found");
      const r = snap.data();
      const players = r.players || {};
      if (r.hostUid === uid) return { room: r, role: "host" };
      if (players[uid] != null) return { room: r, role: "guest" };
      if (r.status !== "waiting") throw new Error("started");
      if (Object.keys(players).length >= Cloud.ROOM_MAX) throw new Error("full");
      await updateDoc(ref, { [`players.${uid}`]: name });
      return { room: { ...r, players: { ...players, [uid]: name } }, role: "guest" };
    };

    // Värden startar spelet när alla som ska vara med har anslutit
    Cloud.startRoom = async (code) => {
      await ensureUser();
      await updateDoc(doc(db, "rooms", code), { status: "playing" });
    };

    Cloud.watchRoom = (code, cb, onError) =>
      onSnapshot(doc(db, "rooms", code), (s) => cb(s.exists() ? s.data() : null), onError);

    Cloud.submitAnswer = async (code, i, data) => {
      const uid = await ensureUser();
      await setDoc(doc(db, "rooms", code, "answers", `${uid}_${i}`), {
        ...data, uid, i, createdAt: serverTimestamp(),
      });
    };

    // Slutresultat för parallella duellägen (överlevnad/tidsrace): ett dokument per spelare
    Cloud.submitFinal = async (code, { score, correct }) => {
      const uid = await ensureUser();
      await setDoc(doc(db, "rooms", code, "finals", uid), { uid, score, correct, createdAt: serverTimestamp() });
    };

    // Ställning under spelets gång i parallella lägen: ett dokument per spelare som skrivs över
    Cloud.submitProgress = async (code, { score, correct, done }) => {
      const uid = await ensureUser();
      await setDoc(doc(db, "rooms", code, "progress", uid), { uid, score, correct, done: !!done, updatedAt: serverTimestamp() });
    };
    Cloud.watchProgress = (code, cb, onError) =>
      onSnapshot(collection(db, "rooms", code, "progress"), (snap) => cb(snap.docs.map((d) => d.data())), onError);

    Cloud.watchFinals = (code, cb, onError) =>
      onSnapshot(collection(db, "rooms", code, "finals"), (snap) => cb(snap.docs.map((d) => d.data())), onError);

    Cloud.watchAnswers = (code, cb, onError) =>
      onSnapshot(collection(db, "rooms", code, "answers"), (snap) => cb(snap.docs.map((d) => d.data())), onError);
  } catch (e) {
    console.warn("Firebase kunde inte startas:", e);
    Cloud.enabled = false;
  }
}
Cloud.settled = true;
window.dispatchEvent(new Event("cloud-ready"));
