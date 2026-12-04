(() => {
  "use strict";

  /* ---------- Hjälpfunktioner ---------- */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignorera */ } },
  };

  const FEATS = WORLD_DATA.features;
  const WORLD = "Hela världen";
  const REGIONS = [WORLD, "Europa", "Asien", "Afrika", "Nordamerika", "Sydamerika", "Oceanien"];
  const MAX_PTS = 1000;
  const SCALE_KM = 500; // poängen halveras ungefär var 350:e km
  const MODES = ["pin", "choice", "country"];
  const parseMode = (m) => (MODES.includes(m) ? m : "pin");
  const MODE_LABEL = { pin: "kartläge", choice: "flervalsläge", euchoice: "välj huvudstad Europa", country: "land-läge", survival: "överlevnad", race: "tidsrace",
    usa: "amerikanska stater", landskap: "svenska landskap", stader: "svenska städer" };
  // Extra spellägen med egen kartdata: områden man ska markera (kind "area") eller platser man ska placera (kind "point")
  const SWEDEN_VIEW = [[9.5, 54.8], [25, 69.8]];
  const REGION_GAMES = {
    // vyn visar de 48 sammanhängande staterna; Alaska och Hawaii får en vidare vy (wideView) så att de syns
    usa: { script: "data/usa.js", global: "USA_REGIONS", kind: "area", view: [[-127, 23], [-65, 50]],
      wideView: [[-179, 17], [-64, 72]], wideIds: ["AK", "HI"],
      kicker: "Staten", prompt: "Markera staten", thing: "staten" },
    landskap: { script: "data/landskap.js", global: "LANDSKAP_REGIONS", kind: "area", view: SWEDEN_VIEW,
      kicker: "Landskapet", prompt: "Markera landskapet", thing: "landskapet" },
    stader: { script: "data/landskap.js", global: "LANDSKAP_REGIONS", kind: "point", view: SWEDEN_VIEW,
      kicker: "Staden", scaleKm: 80 }, // landskapsgränserna visas som orientering
  };
  const isRegionMode = (m) => !!REGION_GAMES[m];
  const LIVES = 3;
  const RACE_SECONDS = 60;   // tidsrace: total tid
  const RACE_PENALTY = 3;    // sekunder som dras av vid fel svar
  const RACE_PTS = 100;      // poäng per rätt svar
  const COUNTRY_TOLERANCE_KM = 150; // små länder: klick nära huvudstaden räknas
  const REGION_VIEW = { // startvy per område i land-läget (visar inte facit)
    [WORLD]: [[-175, -58], [180, 78]], Europa: [[-25, 33], [50, 72]], Asien: [[25, -12], [150, 58]],
    Afrika: [[-20, -37], [55, 38]], Nordamerika: [[-170, 5], [-50, 75]],
    Sydamerika: [[-85, -57], [-33, 14]], Oceanien: [[108, -48], [180, 8]],
  };
  const REGION_SLUG = { [WORLD]: "world", Europa: "europa", Asien: "asien", Afrika: "afrika",
    Nordamerika: "nordamerika", Sydamerika: "sydamerika", Oceanien: "oceanien" };
  const BOARD_TITLE = { euchoice: "välj huvudstad Europa", usa: "amerikanska stater", landskap: "svenska landskap", stader: "svenska städer" };
  const BOARD_MODE = { survival: "överlevnad", race: "tidsrace", pin: "placera huvudstaden", choice: "välj huvudstaden", country: "gissa landet" };
  const boardRef = (kind, region) => ({
    kind: "board", id: `${kind}-${REGION_SLUG[region] || "world"}`,
    title: BOARD_TITLE[kind] ? `Topplista – ${BOARD_TITLE[kind]}` : `Topplista – ${BOARD_MODE[kind]}, ${region.toLowerCase()}`,
  });
  // Lägen med poängtopplista för 10 frågor (utöver överlevnad/tidsrace)
  const SCORE_BOARDS = ["euchoice", "usa", "landskap", "stader", "pin", "choice", "country"];
  const PIN_OK_PTS = 550; // ≥ 550 poäng (ca 300 km) räknas som "klarad" i kartläget

  /* ---------- Repetition (Leitner-boxar, sparas lokalt) ---------- */
  const STATS_KEY = "wc.stats";
  const INTERVALS_DAYS = [0, 1, 3, 7, 14, 30]; // väntetid per box vid rätt svar
  const DAY_MS = 864e5;
  const FEAT_BY_ID = Object.fromEntries(FEATS.map((f) => [f.properties.id, f]));
  function loadStats() {
    try { const s = JSON.parse(store.get(STATS_KEY) || "{}"); return s && typeof s === "object" ? s : {}; }
    catch { return {}; }
  }
  // Registrerar ett svar. Missade länder (miss > 0) hamnar i repetitionen tills de klarats flera gånger.
  function recordResult(id, correct) {
    if (!FEAT_BY_ID[id]) return { box: 0, seen: 0, miss: 0, due: 0 }; // bara länder ingår i repetitionen
    const s = loadStats();
    const e = s[id] || { box: 0, seen: 0, miss: 0, due: 0 };
    e.seen++;
    if (correct) e.box = Math.min(5, e.box + 1); else { e.box = 0; e.miss++; }
    e.due = Date.now() + (correct ? INTERVALS_DAYS[e.box] * DAY_MS : 0);
    e.last = Date.now();
    s[id] = e;
    store.set(STATS_KEY, JSON.stringify(s));
    scheduleSync();
    return e;
  }

  // Slår ihop två statistikuppsättningar: per land vinner den senast uppdaterade posten.
  function cleanStats(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : 0);
    for (const [id, e] of Object.entries(raw)) {
      if (!FEAT_BY_ID[id] || !e || typeof e !== "object") continue;
      out[id] = { box: num(e.box, 0, 5), seen: num(e.seen, 0, 1e6), miss: num(e.miss, 0, 1e6),
        due: num(e.due, 0, 8.64e15), last: num(e.last, 0, 8.64e15) };
    }
    return out;
  }
  function mergeStats(a, b) {
    const out = { ...a };
    for (const [id, e] of Object.entries(b)) {
      const l = out[id];
      if (!l || (e.last || 0) > (l.last || 0) || ((e.last || 0) === (l.last || 0) && e.seen > l.seen)) out[id] = e;
    }
    return out;
  }
  // Länder som är dags att repetera, mest försenade först
  function dueIds() {
    const now = Date.now();
    return Object.entries(loadStats())
      .filter(([id, e]) => FEAT_BY_ID[id] && e.miss > 0 && e.due <= now)
      .sort((a, b) => a[1].due - b[1].due)
      .map(([id]) => id);
  }
  function statsSummary() {
    const all = Object.entries(loadStats()).filter(([id, e]) => FEAT_BY_ID[id] && e.miss > 0);
    return { missed: all.length, mastered: all.filter(([, e]) => e.box >= 3).length, due: dueIds().length };
  }

  /* ---------- Profil: namn, rekord och historik (lokalt, synkas om man loggar in) ---------- */
  const BEST_MODES = ["pin", "choice", "euchoice", "country", "survival", "race", "usa", "landskap", "stader"];
  const HISTORY_MAX = 50;
  const KIND_LABEL = { pin: "📍 Placera huvudstad", choice: "🔤 Välj huvudstad", euchoice: "🏛️ Välj huvudstad Europa", country: "🌍 Gissa landet",
    survival: "❤️ Överlevnad", race: "⏱️ Tidsrace",
    usa: "🗽 Amerikanska stater", landskap: "🌲 Svenska landskap", stader: "🏙️ Svenska städer", daily: "📅 Dagens utmaning", review: "🔁 Repetition" };
  const getName = () => (store.get("wc.name") || "").slice(0, 20);
  function setName(n) {
    n = String(n || "").trim().slice(0, 20);
    if (n === getName()) return;
    store.set("wc.name", n);
    store.set("wc.nameAt", String(Date.now()));
    nameInp.value = n;
    const pn = $("#profName"); if (pn) pn.value = n;
    scheduleSync();
  }
  function loadBests() {
    const o = {};
    for (const m of BEST_MODES) { const v = parseInt(store.get("wc.best." + m) || "0", 10); if (v > 0) o[m] = v; }
    return o;
  }
  function cleanBests(raw) {
    const o = {};
    if (raw && typeof raw === "object") for (const m of BEST_MODES) { const v = Number(raw[m]); if (Number.isFinite(v) && v > 0) o[m] = Math.min(1e6, Math.round(v)); }
    return o;
  }
  const mergeBests = (a, b) => { const o = { ...a }; for (const [m, v] of Object.entries(b)) if (!(o[m] >= v)) o[m] = v; return o; };
  function cleanHistory(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const e of raw) {
      if (!e || typeof e !== "object" || !Number.isFinite(e.t) || !KIND_LABEL[e.k]) continue;
      const x = { t: Math.round(e.t), k: e.k, r: REGIONS.includes(e.r) ? e.r : WORLD,
        s: Math.max(0, Math.min(1e6, Math.round(Number(e.s) || 0))), n: Math.max(0, Math.min(999, Math.round(Number(e.n) || 0))) };
      if (Number.isFinite(e.c)) x.c = Math.max(0, Math.min(999, Math.round(e.c)));
      if (typeof e.o === "string") x.o = e.o.slice(0, 60);
      if (e.w === "w" || e.w === "l" || e.w === "d") x.w = e.w;
      if (e.ref && (e.ref.k === "c" || e.ref.k === "d") && typeof e.ref.id === "string" && e.ref.id.length <= 24) x.ref = { k: e.ref.k, id: e.ref.id };
      out.push(x);
    }
    return out.sort((a, b) => b.t - a.t).slice(0, HISTORY_MAX);
  }
  function loadHistory() { try { return cleanHistory(JSON.parse(store.get("wc.history") || "[]")); } catch { return []; } }
  const saveHistory = (h) => store.set("wc.history", JSON.stringify(h.slice(0, HISTORY_MAX)));
  function mergeHistory(a, b) {
    const byT = new Map();
    for (const e of [...b, ...a]) byT.set(e.t, { ...byT.get(e.t), ...e });
    return [...byT.values()].sort((x, y) => y.t - x.t).slice(0, HISTORY_MAX);
  }
  function patchHistory(t, patch) {
    const h = loadHistory(), e = h.find((x) => x.t === t);
    if (e) { Object.assign(e, patch); saveHistory(h); scheduleSync(); }
  }
  // ISO-vecka (UTC) som sex siffror, t.ex. 202648. Veckolistor får ett eget id och nollställs därmed varje vecka.
  function weekKey(d = new Date()) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    const y = t.getUTCFullYear();
    const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
    return `${y}${String(w).padStart(2, "0")}`;
  }
  // Veckolistor jag skickat in till (behövs för att kunna radera dem vid kontoradering)
  const WEEK_BOARD_RE = /^(survival|race|euchoice|usa|landskap|stader|pin|choice|country)-(world|europa|asien|afrika|nordamerika|sydamerika|oceanien)-w\d{6}$/;
  const cleanBoards = (raw) => (Array.isArray(raw) ? [...new Set(raw.filter((x) => typeof x === "string" && WEEK_BOARD_RE.test(x)))] : []).slice(-100);
  function loadBoards() { try { return cleanBoards(JSON.parse(store.get("wc.boards") || "[]")); } catch { return []; } }
  function rememberBoard(id) {
    const all = cleanBoards([...loadBoards(), id]);
    store.set("wc.boards", JSON.stringify(all));
    scheduleSync();
  }

  // Loggar det avslutade spelet i historiken
  function logGame() {
    const c = G.cfg;
    const kind = c.review ? "review" : c.survival ? "survival" : c.race ? "race"
      : c.cloud && c.cloud.kind === "daily" ? "daily" : c.variant || c.mode;
    const e = { t: Date.now(), k: kind, r: c.region, s: G.score, n: G.results.length };
    if (c.survival || c.race) e.c = G.correct;
    if (c.duel) {
      e.o = String(c.duel.oppName).slice(0, 60);
      if (!c.duel.parallel) e.w = placeOf(G.score, c.duel.others.map((o) => G.duel.scores[o.uid] || 0)).w;
    }
    if (c.cloud) e.ref = { k: c.cloud.kind === "daily" ? "d" : "c", id: c.cloud.id };
    G.histT = e.t;
    saveHistory([e, ...loadHistory()]);
    scheduleSync();
  }

  /* ---------- Geometri ---------- */
  const polys = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
  function bboxOf(ring) {
    let w = 181, s = 91, e = -181, n = -91;
    for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
    return [w, s, e, n];
  }
  // bbox för landets största delpolygon (undviker t.ex. Alaska/Aleuterna för USA)
  const INFO = {};
  for (const f of FEATS) {
    let best = null, area = -1;
    for (const p of polys(f.geometry)) {
      const b = bboxOf(p[0]);
      const a = (b[2] - b[0]) * (b[3] - b[1]);
      if (a > area) { area = a; best = b; }
    }
    INFO[f.properties.id] = { bbox: best, small: area < 12 };
  }
  function km(a, b) {
    const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  const pointsFor = (d) => Math.round(MAX_PTS * Math.exp(-d / SCALE_KM));
  function viewFor(id) {
    const [w, s, e, n] = INFO[id].bbox;
    const cx = (w + e) / 2, cy = (s + n) / 2;
    const sx = Math.max(e - w, 22) * 1.6, sy = Math.max(n - s, 15) * 1.6;
    return [[clamp(cx - sx / 2, -180, 180), clamp(cy - sy / 2, -80, 80)],
            [clamp(cx + sx / 2, -180, 180), clamp(cy + sy / 2, -80, 80)]];
  }

  /* ---------- Slump med seed (samma frågor för båda spelarna) ---------- */
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const newSeed = () => Math.random().toString(36).slice(2, 8);

  /* ---------- Utmaning från länk ---------- */
  const params = new URLSearchParams(location.search);
  const Cloud = () => window.Cloud || { enabled: false };
  const cloudReady = new Promise((res) => {
    if (window.Cloud && window.Cloud.settled) res();
    else window.addEventListener("cloud-ready", res, { once: true });
  });
  const utcDate = () => new Date().toISOString().slice(0, 10);
  const cloudId = (params.get("c") || "").replace(/[^a-z0-9]/gi, "").slice(0, 20);
  let challenge = params.get("seed") ? {
    seed: params.get("seed").slice(0, 24),
    region: REGIONS.includes(params.get("r")) ? params.get("r") : WORLD,
    mode: parseMode(params.get("m")),
    n: clamp(parseInt(params.get("n"), 10) || 10, 5, 20),
    from: (params.get("from") || "").slice(0, 20),
    score: Number.isFinite(parseInt(params.get("fs"), 10)) ? parseInt(params.get("fs"), 10) : null,
  } : null;

  /* ---------- Karta (helt gratis: bara Natural Earth-länder, ingen kartleverantör) ---------- */
  const COLORS = { ocean: "#0b1d2e", land: "#2c4a63", border: "#0b1d2e", target: "#ffb703" };
  const emptyFC = { type: "FeatureCollection", features: [] };
  const map = new maplibregl.Map({
    container: "map",
    attributionControl: false,
    style: {
      version: 8,
      sources: { world: { type: "geojson", data: WORLD_DATA }, overlay: { type: "geojson", data: emptyFC },
        regions: { type: "geojson", data: emptyFC } },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": COLORS.ocean } },
        { id: "land", type: "fill", source: "world", paint: { "fill-color": COLORS.land } },
        { id: "borders", type: "line", source: "world", paint: { "line-color": COLORS.border, "line-width": 0.7 } },
        { id: "reg-fill", type: "fill", source: "regions", paint: { "fill-color": "#3b6285", "fill-opacity": 0.95 } },
        { id: "reg-line", type: "line", source: "regions", paint: { "line-color": "#0b1d2e", "line-width": 0.9 } },
        { id: "reg-target", type: "fill", source: "regions", filter: ["==", ["get", "id"], ""],
          paint: { "fill-color": COLORS.target, "fill-opacity": 0.9 } },
        { id: "target", type: "fill", source: "world", filter: ["==", ["get", "id"], ""],
          paint: { "fill-color": COLORS.target, "fill-opacity": 0.9 } },
        { id: "ring", type: "circle", source: "overlay", filter: ["==", ["get", "kind"], "ring"],
          paint: { "circle-radius": 18, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": COLORS.target, "circle-stroke-width": 3 } },
        { id: "link", type: "line", source: "overlay", filter: ["==", ["get", "kind"], "link"],
          paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 2] } },
        { id: "trail", type: "line", source: "overlay", filter: ["==", ["get", "kind"], "trail"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": COLORS.target, "line-width": 2.5, "line-opacity": 0.9 } },
      ],
    },
    center: [10, 25], zoom: 1.4, minZoom: 0.8, maxZoom: 9, dragRotate: false, touchPitch: false,
  });
  // Kontrollerna ligger uppe (under topplisten) så att inget döljs av spelpanelen längst ned
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "Kartdata: Natural Earth" }), "top-left");
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  map.touchZoomRotate.disableRotation();
  // Starta inte spelet förrän kartstilen är laddad
  const startBtn = $("#btnStart");
  const startLabel = startBtn.textContent;
  let mapReady = false;
  let challengeReady = !cloudId; // en sparad utmaning (?c=...) hämtas från Firebase först
  function updateStartBtn() {
    startBtn.disabled = !(mapReady && challengeReady);
    $("#btnDaily").disabled = !mapReady;
    startBtn.textContent = !mapReady ? "Laddar karta…" : !challengeReady ? "Hämtar utmaning…"
      : challenge ? "Anta utmaningen" : startLabel;
  }
  updateStartBtn();
  map.on("load", () => { mapReady = true; updateStartBtn(); });
  const overlay = (features) => map.getSource("overlay")?.setData({ type: "FeatureCollection", features });
  const setTarget = (id) => map.setFilter("target", ["==", ["get", "id"], id || ""]);
  const PAD = { top: 96, bottom: 230, left: 60, right: 60 };

  function pinEl(kind, label) {
    const el = document.createElement("div");
    const pin = document.createElement("div");
    pin.className = "pin " + kind;
    el.appendChild(pin);
    if (label) {
      const l = document.createElement("div");
      l.className = "pin-label";
      l.textContent = label;
      el.appendChild(l);
    }
    return el;
  }

  /* ---------- Startskärm ---------- */
  let mode = challenge ? challenge.mode : "pin";
  const regionSel = $("#region"), roundsSel = $("#rounds"), nameInp = $("#name");
  REGIONS.forEach((r) => regionSel.add(new Option(r, r)));
  nameInp.value = store.get("wc.name") || "";
  nameInp.addEventListener("change", () => setName(nameInp.value));

  let regionBefore = WORLD;
  function setMode(m) {
    const prev = mode;
    mode = m;
    if (m === "euchoice" && prev !== "euchoice") { regionBefore = regionSel.value; regionSel.value = "Europa"; }
    else if (m !== "euchoice" && prev === "euchoice") regionSel.value = regionBefore || WORLD;
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    roundsSel.disabled = !!challenge || m === "survival" || m === "race"; // spelas tills liven/tiden är slut
    regionSel.disabled = !!challenge || isRegionMode(m) || m === "euchoice"; // egen karta / låst till Europa
    showBest();
    updateBoardBtn();
  }
  document.querySelectorAll("#modeSeg button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

  function showBest() {
    const b = parseInt(store.get("wc.best." + mode) || "0", 10);
    $("#best").textContent = b ? `Ditt rekord (${MODE_LABEL[mode]}): ${b} ${mode === "survival" ? "länder" : "poäng"}` : "";
  }

  function applyChallenge() {
    if (!challenge) return;
    mode = challenge.mode;
    regionSel.value = challenge.region;
    roundsSel.value = String(challenge.n);
    [regionSel, roundsSel].forEach((el) => (el.disabled = true));
    document.querySelectorAll("#modeSeg button").forEach((b) => (b.disabled = true));
    const banner = $("#challengeBanner");
    banner.hidden = false;
    banner.textContent = challenge.from
      ? `${challenge.from} utmanar dig!` + (challenge.score != null ? ` Slå ${challenge.score} poäng.` : "")
      : "Du har fått en utmaning – samma frågor som din kompis.";
    $("#daily").hidden = true;
    setMode(mode);
    updateStartBtn();
  }

  /* ---------- Konto + synk av statistik ---------- */
  let resolveAcctReady;
  const acctReady = new Promise((r) => { resolveAcctReady = r; });
  let acct = { signedIn: false, name: "" };
  let syncTimer = null;
  let deleting = false;
  const acctMsg = (t) => { $("#profAcctInfo").textContent = t; };

  function renderAcct() {
    $("#btnAcct").hidden = acct.signedIn;
    $("#btnLogout").hidden = false; // även anonyma kan gå tillbaka till inloggningsskärmen
    $("#profAcctInfo").textContent = acct.signedIn
      ? `Inloggad${acct.name ? " som " + acct.name : ""} – profilen synkas mellan enheter.`
      : "Du spelar anonymt. Logga in för att spara profilen och ta med den till andra enheter.";
    $("#acctInfo").textContent = acct.signedIn ? "☁️ Inloggad – profilen synkas" : "Du spelar anonymt";
  }

  // Hämtar molnets profil, slår ihop med den lokala (statistik, rekord, historik, namn) och sparar tillbaka.
  async function syncStats() {
    if (deleting) return;
    try {
      const remote = await Cloud().loadProfile();
      const stats = mergeStats(cleanStats(loadStats()), cleanStats(remote.stats));
      const bests = mergeBests(loadBests(), cleanBests(remote.bests));
      const history = mergeHistory(loadHistory(), cleanHistory(remote.history));
      const boards = cleanBoards([...cleanBoards(remote.boards), ...loadBoards()]);
      // namn: senast ändrade vinner; saknas namn helt föreslår vi förnamnet från Google
      const rName = String(remote.name || "").slice(0, 20), rAt = Number(remote.nameAt) || 0;
      const lAt = parseInt(store.get("wc.nameAt") || "0", 10);
      let name = getName(), nameAt = lAt;
      if (rName && (!name || rAt > lAt)) { name = rName; nameAt = rAt; }
      if (!name && acct.name) { name = acct.name.split(" ")[0].slice(0, 20); nameAt = Date.now(); }
      store.set(STATS_KEY, JSON.stringify(stats));
      for (const [m, v] of Object.entries(bests)) store.set("wc.best." + m, String(v));
      saveHistory(history);
      store.set("wc.boards", JSON.stringify(boards));
      store.set("wc.name", name); store.set("wc.nameAt", String(nameAt));
      nameInp.value = name;
      await Cloud().saveProfile({ stats, name, nameAt, bests, history, boards });
      await Cloud().setPublicName(name || "Spelare").catch(() => {});
      showBest();
      if (!$("#profile").hidden) renderProfile();
      acctMsg("Synkat ✓");
    } catch (e) {
      console.warn("Synk misslyckades", e);
      acctMsg("Kunde inte synka just nu. Försöker igen vid nästa spel.");
    }
  }
  // Skickar uppdateringar till molnet med liten fördröjning (om man är inloggad)
  function scheduleSync() {
    if (!acct.signedIn || deleting) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncStats, 3000);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && syncTimer) { clearTimeout(syncTimer); syncTimer = null; syncStats(); }
  });

  cloudReady.then(async () => {
    if (!Cloud().enabled) { resolveAcctReady(); return; }
    if (!challenge && !cloudId) $("#acct").hidden = false;
    try {
      acct = await Cloud().restoreUser();
      resolveAcctReady();
      renderAcct();
      if (acct.signedIn) await syncStats();
    } catch (e) { console.warn(e); renderAcct(); }
    resolveAcctReady();
    await loadFriends();
    handleInvite();
  });

  /* ---------- Min profil ---------- */
  const histScore = (e) => (e.k === "survival" ? `${e.c ?? 0} ${e.c === 1 ? "land" : "länder"}`
    : e.k === "race" ? `${e.s} p` : e.n ? `${e.s} / ${e.n * MAX_PTS}` : `${e.s} p`);
  function histRow(e) {
    const date = new Date(e.t).toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
    const duel = e.o ? ` · duell mot ${esc(e.o)}${e.w === "w" ? " 🏆" : e.w === "l" ? " ✗" : e.w === "d" ? " 🤝" : ""}` : "";
    return `<li><span>${date} · ${KIND_LABEL[e.k]}${REGION_GAMES[e.k] ? "" : " · " + esc(e.r.toLowerCase())}${duel}</span><span class="pts">${histScore(e)}</span></li>`;
  }
  function renderProfile() {
    $("#profName").value = getName();
    $("#profCloud").hidden = !Cloud().enabled;
    renderAcct();
    const b = loadBests();
    $("#profBests").innerHTML = BEST_MODES.map((m) =>
      `<div class="stat"><span>${KIND_LABEL[m]}</span><b>${b[m] ? b[m] + (m === "survival" ? " länder" : " p") : "–"}</b></div>`).join("");
    const h = loadHistory();
    $("#profHistory").innerHTML = h.length ? h.map(histRow).join("") : "<li><span>Inga spel än.</span></li>";
    renderFriends();
    renderChallenges();
  }
  function openProfile() { $("#start").hidden = true; renderProfile(); $("#profile").hidden = false; }
  function closeProfile() { $("#profile").hidden = true; $("#start").hidden = false; showBest(); }
  /* ---------- Kompisar och utmaningshistorik ---------- */
  let friends = []; // [{ uid, name, pid }]
  const boxUnsubs = new Map();
  const pageUrl = () => location.origin + location.pathname;
  const fmtDate = (t) => new Date(t).toLocaleDateString("sv-SE", { day: "numeric", month: "short" });

  async function shareLink(link, text) {
    try { if (navigator.share) { await navigator.share({ title: "Världens huvudstäder", text, url: link }); return "shared"; } }
    catch { return "cancel"; }
    try { await navigator.clipboard.writeText(`${text} ${link}`); return "copied"; }
    catch { window.prompt("Kopiera länken:", link); return "prompt"; }
  }

  async function loadFriends() {
    if (!acct.signedIn || !Cloud().enabled) { friends = []; return; }
    try { friends = await Cloud().listFriends(); } catch (e) { console.warn("Kunde inte hämta kompisar", e); }
    if (!$("#profile").hidden) renderFriends();
  }

  function renderFriends() {
    $("#profFriendsBox").hidden = !Cloud().enabled;
    $("#btnInvite").disabled = !acct.signedIn;
    $("#friendHint").textContent = acct.signedIn
      ? "Skicka din inbjudningslänk. När kompisen öppnar den och loggar in blir ni kompisar och kan jämföra er på topplistorna."
      : "Logga in med Google för att kunna lägga till kompisar.";
    $("#profFriends").innerHTML = friends.length
      ? friends.map((f) => `<li><span>${esc(f.name || "Spelare")}</span>` +
        `<button type="button" class="miniback minibtn" data-pid="${esc(f.pid)}" aria-label="Ta bort kompis">✕</button></li>`).join("")
      : "<li><span>Inga kompisar än.</span></li>";
  }
  $("#profFriends").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button[data-pid]");
    if (!b || !window.confirm("Ta bort kompisen?")) return;
    try {
      await Cloud().removeFriend(b.dataset.pid);
      friends = friends.filter((f) => f.pid !== b.dataset.pid);
      renderFriends();
    } catch (e) { console.warn(e); }
  });
  $("#btnInvite").addEventListener("click", async () => {
    const uid = Cloud().uid;
    if (!uid) return;
    const r = await shareLink(`${pageUrl()}?friend=${uid}`, "Bli min kompis i Världens huvudstäder!");
    if (r === "copied") $("#friendHint").textContent = "Länk kopierad – klistra in i chatten!";
  });

  // Inbjudan via ?friend=UID: visa vem som bjuder in och låt användaren acceptera
  const inviteUid = (params.get("friend") || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  async function handleInvite() {
    if (!inviteUid || !Cloud().enabled) return;
    const banner = $("#friendBanner"), msg = $("#friendMsg"), btn = $("#btnFriendAdd");
    banner.hidden = false; btn.hidden = true; msg.textContent = "Hämtar inbjudan…";
    try {
      const name = await Cloud().getPublicName(inviteUid);
      if (!name) { msg.textContent = "Inbjudan kunde inte hittas. Kompisen behöver vara inloggad och ha synkat sin profil."; return; }
      if (inviteUid === Cloud().uid) { msg.textContent = "Det här är din egen inbjudningslänk – skicka den till en kompis."; return; }
      if (friends.some((f) => f.uid === inviteUid)) { msg.textContent = `Du och ${name} är redan kompisar ✓`; return; }
      msg.textContent = `${name} vill bli din kompis!`;
      btn.hidden = false;
      btn.textContent = acct.signedIn ? `Lägg till ${name}` : `Logga in och lägg till ${name}`;
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          if (!acct.signedIn) { const a = await askLogin(); if (!a) { btn.disabled = false; return; } acct = a; renderAcct(); await syncStats(); await loadFriends(); }
          await Cloud().addFriend(inviteUid);
          await loadFriends();
          msg.textContent = `Du och ${name} är nu kompisar ✓`;
          btn.hidden = true;
        } catch (e) { console.warn(e); msg.textContent = "Det gick inte att lägga till kompisen. Försök igen."; }
        btn.disabled = false;
      };
    } catch (e) { console.warn(e); msg.textContent = "Inbjudan kunde inte hämtas."; }
  }

  // Utmaningar och dueller: ställning, dela länk och revansch
  function renderChallenges() {
    boxUnsubs.forEach((u) => u());
    boxUnsubs.clear();
    const rows = loadHistory().filter((e) => (e.ref && e.ref.k === "c") || e.o);
    $("#profChallenges").innerHTML = rows.length ? rows.map((e) => {
      const duel = e.o ? ` · duell mot ${esc(e.o)}${e.w === "w" ? " 🏆" : e.w === "l" ? " ✗" : e.w === "d" ? " 🤝" : ""}` : "";
      const acts = [];
      if (e.ref && e.ref.k === "c") {
        acts.push(`<button type="button" class="miniback minibtn" data-act="board" data-t="${e.t}">Ställning</button>`,
          `<button type="button" class="miniback minibtn" data-act="share" data-t="${e.t}">Dela</button>`);
      }
      if (e.o) acts.push(`<button type="button" class="miniback minibtn" data-act="rematch" data-t="${e.t}">Revansch</button>`);
      return `<li class="chli"><div class="chhead"><span>${fmtDate(e.t)} · ${KIND_LABEL[e.k]} · ${esc(e.r.toLowerCase())}${duel} · ${histScore(e)}</span>` +
        `<span class="acts">${acts.join("")}</span></div><div class="chboard" hidden></div></li>`;
    }).join("") : "<li><span>Inga utmaningar eller dueller än.</span></li>";
  }
  $("#profChallenges").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button[data-act]");
    if (!b) return;
    const t = Number(b.dataset.t), e = loadHistory().find((x) => x.t === t);
    if (!e) return;
    if (b.dataset.act === "share" && e.ref) {
      const r = await shareLink(`${pageUrl()}?c=${e.ref.id}`, "Kan du slå mig på världens huvudstäder?");
      if (r === "copied") b.textContent = "Kopierad ✓";
    } else if (b.dataset.act === "board" && e.ref) {
      const box = b.closest("li").querySelector(".chboard");
      if (!box.hidden) { box.hidden = true; const u = boxUnsubs.get(t); if (u) u(); boxUnsubs.delete(t); return; }
      box.hidden = false;
      boxUnsubs.set(t, renderBoard(box, { kind: "challenge", id: e.ref.id, title: "Ställning" }));
    } else if (b.dataset.act === "rematch") {
      b.disabled = true;
      try {
        const parallel = e.k === "survival" || e.k === "race";
        const code = await Cloud().createRoom(
          { seed: newSeed(), region: e.k === "euchoice" ? "Europa" : e.r, mode: e.k === "euchoice" ? "choice" : e.k,
            n: parallel ? 10 : clamp(e.n || 10, 5, 20) }, getName() || "Spelare");
        $("#profile").hidden = true;
        openLobby(code);
      } catch (err) { console.warn(err); b.textContent = "Misslyckades"; b.disabled = false; }
    }
  });

  $("#btnProfile").addEventListener("click", openProfile);
  $("#btnProfBack").addEventListener("click", closeProfile);
  // Sida om integritet (nås från Min profil)
  let privacyFrom = "#profile"; // vilken skärm man kom från (Min profil eller inloggningsskärmen)
  const openPrivacy = (from) => (e) => { e.preventDefault(); privacyFrom = from; $(from).hidden = true; $("#privacy").hidden = false; };
  $("#linkPrivacy").addEventListener("click", openPrivacy("#profile"));
  $("#linkPrivacyWelcome").addEventListener("click", openPrivacy("#welcome"));
  $("#btnPrivacyBack").addEventListener("click", () => { $("#privacy").hidden = true; $(privacyFrom).hidden = false; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#privacy").hidden) $("#btnPrivacyBack").click(); });
  $("#profName").addEventListener("change", () => setName($("#profName").value));
  renderAcct();

  $("#btnDelete").addEventListener("click", async () => {
    if (!window.confirm("Radera din profil, dina rekord, din statistik och dina topplisteposter? Det går inte att ångra.")) return;
    const btn = $("#btnDelete"), msg = $("#profDelMsg");
    btn.disabled = true; msg.textContent = "Raderar…";
    deleting = true; clearTimeout(syncTimer); syncTimer = null;
    try {
      if (Cloud().enabled) {
        await Cloud().deleteMyData(loadHistory().map((h) => h.ref).filter(Boolean), loadBoards());
        await Cloud().deleteAuthUser();
      }
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith("wc.")) localStorage.removeItem(k);
        }
      } catch { /* ignorera */ }
      location.href = location.pathname;
    } catch (e) {
      console.warn(e);
      deleting = false;
      msg.textContent = `Kunde inte radera allt (${e.code || e.message}). Försök igen – logga ut och in först om det inte går.`;
      btn.disabled = false;
    }
  });

  // iOS Safari: stoppa pinch-zoom av sidan utom på kartan (touch-action räcker inte i alla versioner)
  document.addEventListener("gesturestart", (e) => { if (!(e.target.closest && e.target.closest("#map"))) e.preventDefault(); }, { passive: false });

  // Dator/laptop: pinch på styrplatta (och Ctrl + hjul) zoomar annars hela sidan; tillåt det bara på kartan
  document.addEventListener("wheel", (e) => { if (e.ctrlKey && !(e.target.closest && e.target.closest("#map"))) e.preventDefault(); }, { passive: false });
  document.addEventListener("selectstart", (e) => { if (!(e.target.closest && e.target.closest("input, textarea"))) e.preventDefault(); });
  document.addEventListener("contextmenu", (e) => { if (!(e.target.closest && e.target.closest("#map, input, textarea"))) e.preventDefault(); });

  /* Inloggningsruta: Google eller e-post + lösenord. Returnerar kontot, eller null om man avbryter. */
  const loginErr = (e) => {
    const c = e && e.code;
    return c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request" ? ""
      : c === "auth/popup-blocked" ? "Webbläsaren blockerade popup-fönstret. Tillåt popups och försök igen."
      : c === "auth/unauthorized-domain" ? "Den här adressen är inte godkänd för inloggning."
      : c === "auth/operation-not-allowed" ? "Den här inloggningsmetoden är inte aktiverad i Firebase Console ännu."
      : c === "auth/invalid-email" ? "Skriv en giltig e-postadress."
      : c === "auth/missing-password" ? "Skriv ett lösenord."
      : c === "auth/weak-password" ? "Lösenordet måste vara minst 6 tecken."
      : c === "auth/email-already-in-use" || c === "auth/credential-already-in-use" ? "Det finns redan ett konto med den e-postadressen – tryck Logga in."
      : c === "auth/invalid-credential" || c === "auth/wrong-password" || c === "auth/user-not-found" ? "Fel e-post eller lösenord."
      : c === "auth/too-many-requests" ? "För många försök. Vänta en stund och försök igen."
      : c === "auth/network-request-failed" ? "Ingen uppkoppling. Försök igen."
      : "Inloggningen misslyckades.";
  };
  function askLogin() {
    return new Promise((resolve) => {
      const sheet = $("#loginSheet"), msg = $("#loginMsg"), btns = ["#btnLoginGoogle", "#btnLoginIn", "#btnLoginUp", "#btnLoginReset"].map($);
      const done = (v) => {
        sheet.hidden = true;
        document.body.classList.remove("sheet");
        document.removeEventListener("keydown", onKey);
        btns.forEach((b) => { b.onclick = null; });
        $("#btnLoginClose").onclick = null;
        resolve(v);
      };
      const onKey = (e) => { if (e.key === "Escape") done(null); };
      const run = async (fn) => {
        const email = $("#loginEmail").value.trim(), pass = $("#loginPass").value;
        msg.textContent = "";
        btns.forEach((b) => { b.disabled = true; });
        try { done(await fn(email, pass)); }
        catch (e) { console.warn(e); msg.textContent = loginErr(e); }
        btns.forEach((b) => { b.disabled = false; });
      };
      $("#btnLoginGoogle").onclick = () => run(() => Cloud().signInGoogle());
      $("#btnLoginIn").onclick = () => run((e, p) => Cloud().signInEmail(e, p));
      $("#btnLoginUp").onclick = () => run((e, p) => Cloud().signUpEmail(e, p));
      $("#btnLoginReset").onclick = async () => {
        const email = $("#loginEmail").value.trim();
        if (!email) { msg.textContent = "Skriv din e-postadress ovan först."; return; }
        try { await Cloud().resetPassword(email); msg.textContent = "Vi har skickat ett mejl för att välja nytt lösenord (kolla skräpposten)."; }
        catch (e) { console.warn(e); msg.textContent = loginErr(e); }
      };
      $("#btnLoginClose").onclick = () => done(null);
      document.addEventListener("keydown", onKey);
      msg.textContent = "";
      $("#loginPass").value = "";
      sheet.hidden = false;
      document.body.classList.add("sheet");
      $("#loginEmail").focus();
    });
  }
  $("#loginPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#btnLoginIn").click(); });

  $("#btnAcct").addEventListener("click", async () => {
    const btn = $("#btnAcct");
    btn.disabled = true;
    try {
      {
        const a = await askLogin();
        if (!a) { btn.disabled = false; return; }
        acct = a;
        renderAcct();
        await syncStats();
        await loadFriends();
      }
    } catch (e) {
      console.warn(e);
      const c = e && e.code;
      if (c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request") acctMsg("");
      else if (c === "auth/operation-not-allowed") acctMsg("Google-inloggning är inte aktiverad i Firebase Console ännu.");
      else if (c === "auth/unauthorized-domain") acctMsg("Den här adressen saknas under Authorized domains i Firebase.");
      else if (c === "auth/popup-blocked") acctMsg("Webbläsaren blockerade popup-fönstret. Tillåt popups och försök igen.");
      else acctMsg("Inloggningen misslyckades.");
    }
    btn.disabled = false;
  });

  // Logga ut från huvudsidan: tillbaka till inloggningsskärmen
  $("#btnLogout").addEventListener("click", async () => {
    const btn = $("#btnLogout");
    btn.disabled = true;
    try {
      if (acct.signedIn) { // anonyma behåller sin användare (och sina resultat); de går bara tillbaka till inloggningsskärmen
        await Cloud().signOutUser();
        acct = { signedIn: false, name: "" };
        friends = [];
        renderAcct();
      }
      if (!$("#profile").hidden) $("#profile").hidden = true;
      $("#start").hidden = true;
      introDone = false;
      $("#welcome").hidden = false;
      $("#welcomeMsg").textContent = "";
      $("#btnWelcomeGoogle").disabled = false;
      $("#btnWelcomeGoogle").focus();
    } catch (e) { console.warn(e); $("#acctInfo").textContent = "Det gick inte att logga ut. Försök igen."; }
    btn.disabled = false;
  });

  applyChallenge();
  setMode(mode);

  // Sparad utmaning från Firebase (?c=ID)
  if (cloudId) {
    cloudReady.then(async () => {
      const banner = $("#challengeBanner");
      try {
        if (!Cloud().enabled) throw new Error("no-cloud");
        const c = await Cloud().getChallenge(cloudId);
        if (!c) throw new Error("missing");
        challenge = {
          seed: String(c.seed).slice(0, 24),
          region: REGIONS.includes(c.region) ? c.region : WORLD,
          mode: parseMode(c.mode),
          n: clamp(parseInt(c.n, 10) || 10, 5, 20),
          from: String(c.name || "").slice(0, 20), score: null,
          cloud: { kind: "challenge", id: cloudId },
        };
        applyChallenge();
      } catch {
        banner.hidden = false;
        banner.textContent = "Utmaningen kunde inte hämtas. Du kan spela ett vanligt spel istället.";
      }
      challengeReady = true;
      updateStartBtn();
    });
  }

  // Dagens utmaning (kräver Firebase)
  const dailyDone = () => store.get("wc.dailyDone") === utcDate();
  // Topplista (dagens topplista) visas alltid; Dagens döljs när du redan spelat idag
  const syncDailyTabs = () => { $("#daily").hidden = dailyDone(); $("#tabDailyBoard").hidden = false; };
  function markDailyDone() { store.set("wc.dailyDone", utcDate()); syncDailyTabs(); }
  $("#tabDailyBoard").addEventListener("click", () =>
    showLeaderboard({ kind: "daily", id: utcDate(), title: "Dagens utmaning " + utcDate() + " (Välj huvudstad, Europa)" }));
  // Kollas lokalt direkt och mot molnet efteråt (så att det gäller även på en ny enhet)
  async function checkDailyPlayed() {
    if (!Cloud().enabled || challenge || cloudId) return;
    syncDailyTabs();
    if (dailyDone()) return;
    try { if (await Cloud().getMyResult({ kind: "daily", id: utcDate() })) markDailyDone(); } catch { /* visa fliken */ }
  }
  cloudReady.then(checkDailyPlayed);
  $("#btnDaily").addEventListener("click", async () => {
    if (!mapReady) return;
    const date = utcDate(), ref = { kind: "daily", id: date };
    const btn = $("#btnDaily");
    btn.disabled = true;
    try {
      const mine = await Cloud().getMyResult(ref);
      if (mine) { markDailyDone(); showBoardOnly(ref, mine.score); btn.disabled = false; return; }
    } catch { /* gå vidare och låt spelaren spela */ }
    btn.disabled = false;
    begin({ seed: "daily-" + date, region: "Europa", mode: "choice", n: 10, from: "", score: null, cloud: ref });
  });

  /* ---------- Spelet ---------- */
  let G = null;

  // Urval i duell: de största huvudstäderna först, med tyngdpunkt på Europa (85 %) när hela världen är vald.
  // Ordningen dras med samma seed hos båda spelarna, så ni får identiska frågor.
  const DUEL_EUROPE_SHARE = 0.7;
  const DUEL_SIZE_BIAS = 1;
  function duelOrder(pool, rng, region) {
    const byCont = {};
    pool.forEach((f) => (byCont[f.properties.continent] ||= []).push(f));
    // chansen följer invånarantalet; sänk DUEL_SIZE_BIAS (t.ex. 0.7) för mer variation, höj för tydligare fokus på de största
    const weight = (f) => Math.pow(Math.max(f.properties.pop || 0, 50000), DUEL_SIZE_BIAS);
    const others = Object.keys(byCont).filter((c) => c !== "Europa").length || 1;
    const contWeight = (c) => (region !== WORLD || !byCont.Europa ? 1 : c === "Europa" ? DUEL_EUROPE_SHARE : (1 - DUEL_EUROPE_SHARE) / others);
    const out = [];
    for (;;) {
      const avail = Object.keys(byCont).filter((c) => byCont[c].length);
      if (!avail.length) break;
      let r = rng() * avail.reduce((s, c) => s + contWeight(c), 0), cont = avail[avail.length - 1];
      for (const c of avail) { r -= contWeight(c); if (r <= 0) { cont = c; break; } }
      const arr = byCont[cont];
      let t = rng() * arr.reduce((s, f) => s + weight(f), 0), idx = arr.length - 1;
      for (let i = 0; i < arr.length; i++) { t -= weight(arr[i]); if (t <= 0) { idx = i; break; } }
      out.push(arr.splice(idx, 1)[0]);
    }
    return out;
  }

  function buildRounds(cfg) {
    const rng = mulberry32(xmur3(`${cfg.seed}|${cfg.region}|${cfg.n}`));
    if (isRegionMode(cfg.mode)) {
      const items = regionItems(cfg.mode);
      return shuffle(items, rng).slice(0, Math.min(cfg.n, items.length)).map((p) => ({ p, options: null }));
    }
    const trivial = (p) => { const c = p.capital.toLowerCase(), n = p.name.toLowerCase(); return c.startsWith(n) || n.startsWith(c); };
    const pool = FEATS.filter((f) => (cfg.region === WORLD || f.properties.continent === cfg.region)
      && !(cfg.mode === "country" && trivial(f.properties)));
    const picks = cfg.ids ? cfg.ids.map((id) => FEAT_BY_ID[id]).filter(Boolean)
      : (cfg.duel ? duelOrder(pool, rng, cfg.region) : shuffle(pool, rng)).slice(0, Math.min(cfg.n, pool.length));
    return picks.map((f) => {
      const p = f.properties;
      let options = null;
      if (cfg.mode === "choice") {
        const sameCont = FEATS.filter((x) => x.properties.continent === p.continent && x.properties.id !== p.id);
        const wrong = shuffle(sameCont, rng).slice(0, 3).map((x) => x.properties.capital);
        options = shuffle([p.capital, ...wrong], rng);
      }
      return { p, options };
    });
  }

  /* ---------- Extra spellägen: amerikanska stater, svenska landskap och svenska städer ---------- */
  // Kartdata laddas först när ett av lägena väljs (data/usa.js, data/landskap.js, data/se_cities.js).
  const scriptPromises = {};
  function loadScript(src, globalName) {
    if (window[globalName]) return Promise.resolve();
    return (scriptPromises[src] ||= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { delete scriptPromises[src]; reject(new Error("Kunde inte ladda " + src)); };
      document.head.appendChild(s);
    }));
  }
  async function ensureRegionData(m) {
    const rg = REGION_GAMES[m];
    await loadScript(rg.script, rg.global);
    if (m === "stader") await loadScript("data/se_cities.js", "SE_CITIES");
  }

  let regionsShown = "";
  const setRegionTarget = (id) => map.setFilter("reg-target", ["==", ["get", "id"], id || ""]);
  function showRegions(m) {
    const rg = REGION_GAMES[m];
    if (regionsShown === rg.global) return;
    regionsShown = rg.global;
    map.getSource("regions").setData(window[rg.global]);
  }
  function hideRegions() {
    if (!regionsShown) return;
    regionsShown = "";
    map.getSource("regions").setData(emptyFC);
    setRegionTarget("");
  }

  // Frågorna i ett regionspel: p har id, namn, mittpunkt och (för områden) en bbox att zooma till vid facit
  function regionItems(m) {
    const rg = REGION_GAMES[m];
    if (rg.kind === "point") return window.SE_CITIES.map((c) => ({ id: c.id, name: c.name, cLon: c.lon, cLat: c.lat, kicker: rg.kicker }));
    return window[rg.global].features.map((f) => {
      const q = f.properties, b = q.bbox;
      return { id: q.id, name: q.name, cLon: q.cLon, cLat: q.cLat, kicker: rg.kicker, bboxFit: [[b[0], b[1]], [b[2], b[3]]] };
    });
  }

  // Bekräftar gissningen för det aktuella läget (används av tidsgränsen och Enter)
  function confirmCurrent() {
    (isRegionMode(G.cfg.mode) ? confirmRegion : G.cfg.mode === "country" ? confirmCountry : confirmPin)();
  }

  function confirmRegion() {
    if (G.phase !== "guess" || !G.guess) return;
    const p = G.rounds[G.i].p, rg = REGION_GAMES[G.cfg.mode];
    if (rg.kind === "point") {
      // stad: poäng efter avstånd (kortare skala än för huvudstäder, eftersom Sverige är litet)
      const d = km(G.guess, [p.cLon, p.cLat]);
      const pts = Math.round(MAX_PTS * Math.exp(-d / rg.scaleKm));
      const verdict = d < 10 ? "Mitt i prick!" : d < 30 ? "Mycket nära." : d < 100 ? "Ganska nära." : "Långt ifrån.";
      G.results.push({ name: p.name, capital: "", pts, km: Math.round(d), ok: pts >= PIN_OK_PTS });
      settle(p, `${verdict} Du var <b>${Math.round(d).toLocaleString("sv-SE")} km</b> ifrån · <b>+${pts}</b> poäng`, pts, G.guess,
        { pts, km: Math.round(d), lng: G.guess[0], lat: G.guess[1] });
    } else {
      // område: rätt om du klickat på rätt stat/landskap
      const ok = !!(G.pick && G.pick.id === p.id), pts = ok ? MAX_PTS : 0;
      G.results.push({ name: p.name, capital: "", pts, ok });
      setRegionTarget(p.id);
      settle(p, ok ? `<span class="good">Rätt!</span> <b>+${pts}</b> poäng`
        : `<span class="bad">Fel.</span> Du valde ${esc(G.pick ? G.pick.name : "ingen del av kartan")}.`, pts, null,
        { pts, lng: G.guess[0], lat: G.guess[1], picked: G.pick ? String(G.pick.name).slice(0, 40) : "" });
    }
  }

  function startGame() {
    if (!mapReady || !challengeReady) return;
    if (!challenge && isRegionMode(mode)) {
      startBtn.disabled = true;
      startBtn.textContent = "Laddar kartdata…";
      ensureRegionData(mode)
        .then(() => begin({ seed: newSeed(), region: WORLD, mode, n: parseInt(roundsSel.value, 10), from: "", score: null, cloud: null }))
        .catch((e) => { console.warn(e); $("#best").textContent = "Kunde inte ladda kartdatan. Kontrollera uppkopplingen och försök igen."; })
        .finally(updateStartBtn);
      return;
    }
    if (!challenge && mode === "euchoice") {
      // Välj huvudstad, bara Europa (egna rekord via variant)
      begin({ seed: newSeed(), region: "Europa", mode: "choice", n: parseInt(roundsSel.value, 10), from: "", score: null, cloud: null, variant: "euchoice" });
      return;
    }
    if (!challenge && mode === "race") {
      // flervalsfrågor i 60 sekunder, så många som möjligt
      begin({ seed: newSeed(), region: regionSel.value, mode: "choice", n: 999, from: "", score: null, cloud: null, race: true });
      return;
    }
    if (!challenge && mode === "survival") {
      // pin-frågor, alla länder i området i slumpad ordning, tre liv
      begin({ seed: newSeed(), region: regionSel.value, mode: "pin", n: 999, from: "", score: null, cloud: null, survival: true });
      return;
    }
    begin(challenge
      ? { ...challenge }
      : { seed: newSeed(), region: regionSel.value, mode, n: parseInt(roundsSel.value, 10), from: "", score: null, cloud: null });
  }

  function begin(cfg) {
    const name = nameInp.value.trim().slice(0, 20);
    setName(name);
    G = { cfg, name, rounds: buildRounds(cfg), i: 0, score: 0, results: [], phase: "idle", guess: null, markers: [] };
    $("#start").hidden = true;
    $("#end").hidden = true;
    $("#lobby").hidden = true;
    $("#hud").hidden = false;
    $("#hudTotal").textContent = cfg.survival || cfg.race ? "∞" : G.rounds.length;
    G.lives = LIVES;
    G.correct = 0;
    $("#hudLives").hidden = !cfg.survival;
    $("#hudTime").hidden = !cfg.race;
    updateLives();
    $("#hudBack").hidden = false; // pil tillbaka till huvudmenyn i alla spel
    $("#hudOpp").hidden = !cfg.duel;
    if (cfg.duel && !cfg.duel.others) cfg.duel.others = [{ uid: "", name: cfg.duel.oppName }];
    if (cfg.duel && cfg.duel.parallel) {
      // överlevnad/tidsrace i duell: alla spelar samma frågor i egen takt, resultaten jämförs på slutet
      G.duel = { parallel: true, finals: {}, progress: {}, mine: null, unsub: null };
      const others = cfg.duel.others;
      const hud = () => {
        const done = others.filter((o) => G.duel.finals[o.uid]).length;
        $("#hudOppName").textContent = others.length === 1 ? others[0].name : "Motståndare";
        $("#hudOppScore").textContent = others.length === 1 ? (done ? "klar ✓" : "…") : `${done}/${others.length} klara`;
      };
      hud();
      const u1 = Cloud().watchFinals(cfg.duel.code, (rows) => {
        rows.forEach((r) => { if (r.uid !== Cloud().uid) G.duel.finals[r.uid] = r; });
        hud();
        renderLive();
        updateParallelVs();
      }, () => {});
      // ställningen under spelet: övriga spelares senaste poäng
      const u2 = Cloud().watchProgress ? Cloud().watchProgress(cfg.duel.code, (rows) => {
        rows.forEach((r) => { if (r.uid !== Cloud().uid) G.duel.progress[r.uid] = r; });
        renderLive();
      }, () => {}) : () => {};
      G.duel.unsub = () => { u1(); u2(); };
    } else if (cfg.duel) {
      G.duel = { opp: {}, scores: Object.fromEntries(cfg.duel.others.map((o) => [o.uid, 0])), dropped: new Set(),
        pending: null, unsub: null, waitTimer: null };
      renderOppHud();
      G.duel.unsub = Cloud().watchAnswers(cfg.duel.code, (rows) => {
        const me = Cloud().uid;
        rows.forEach((r) => { if (r.uid !== me) (G.duel.opp[r.i] ||= {})[r.uid] = r; });
        tryDuelReveal();
        updateWaitText();
      }, () => duelError("Tappade kontakten med rummet."));
    }
    nextRound();
    if (cfg.race) startRaceClock();
  }
  $("#btnStart").addEventListener("click", startGame);

  // Tidsrace: gemensam nedräkning (fel svar kortar tiden)
  function startRaceClock() {
    G.raceEnd = Date.now() + RACE_SECONDS * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((G.raceEnd - Date.now()) / 1000));
      const el = $("#hudTime");
      el.textContent = "⏱ " + left + " s";
      el.classList.toggle("low", left <= 10);
      if (left <= 0 && G.phase !== "done") finish();
    };
    tick();
    G.raceTimer = setInterval(tick, 200);
  }

  function raceAnswer(p, ok, text, btn) {
    G.phase = "answered";
    const pts = ok ? RACE_PTS : 0;
    G.score += pts;
    $("#hudScore").textContent = G.score;
    G.results.push({ name: p.name, capital: p.capital, pts, ok, picked: text });
    recordResult(p.id, ok);
    if (ok) G.correct++; else G.raceEnd -= RACE_PENALTY * 1000;
    if (G.cfg.duel && G.cfg.duel.parallel) pushProgress();
    document.querySelectorAll(".options button").forEach((b) => {
      b.disabled = true;
      if (b.textContent === p.capital) b.classList.add("right");
    });
    if (!ok) btn.classList.add("wrong");
    setTimeout(() => {
      if (G.phase === "done") return;
      G.i++;
      if (G.i >= G.rounds.length || G.raceEnd <= Date.now()) finish(); else nextRound();
    }, ok ? 250 : 600);
  }

  const isRtDuel = () => !!(G && G.cfg.duel && !G.cfg.duel.parallel);

  function updateLives() {
    $("#hudLives").textContent = "❤️".repeat(Math.max(0, G.lives)) + "🖤".repeat(Math.max(0, LIVES - G.lives));
  }

  function clearMarkers() { G.markers.forEach((m) => m.remove()); G.markers = []; overlay([]); G.guess = null; }
  function addMarker(el, lngLat) {
    const m = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(lngLat).addTo(map);
    G.markers.push(m);
    return m;
  }

  function nextRound() {
    clearMarkers();
    const r = G.rounds[G.i], p = r.p;
    G.phase = "guess";
    $("#hudRound").textContent = G.i + 1;
    $("#hudScore").textContent = G.score;
    G.pick = null;
    if (isRegionMode(G.cfg.mode)) showRegions(G.cfg.mode); else hideRegions();
    if (isRegionMode(G.cfg.mode)) {
      // stat/landskap/stad ska hittas: ingen markering, bara översikten
      setTarget("");
      setRegionTarget("");
      const rgv = REGION_GAMES[G.cfg.mode];
      map.fitBounds(rgv.wideIds && rgv.wideIds.includes(p.id) ? rgv.wideView : rgv.view, { padding: PAD, maxZoom: 6, duration: 700 });
    } else if (G.cfg.mode === "country") {
      // landet ska gissas: visa ingen markering, bara områdets översikt
      setTarget("");
      map.fitBounds(REGION_VIEW[G.cfg.region] || REGION_VIEW[WORLD], { padding: PAD, maxZoom: 4, duration: 700 });
    } else {
      setTarget(p.id);
      if (INFO[p.id].small) {
        const [w, s, e, n] = INFO[p.id].bbox;
        overlay([{ type: "Feature", properties: { kind: "ring" }, geometry: { type: "Point", coordinates: [(w + e) / 2, (s + n) / 2] } }]);
      }
      map.fitBounds(viewFor(p.id), { padding: PAD, maxZoom: 6, duration: 700 });
    }

    const panel = $("#panel");
    panel.hidden = false;
    const timerHtml = isRtDuel() ? `<span id="timer" class="timer">${DUEL_SECONDS} s</span>` : "";
    if (isRegionMode(G.cfg.mode)) {
      const rg = REGION_GAMES[G.cfg.mode];
      panel.innerHTML = rg.kind === "point"
        ? `${timerHtml}<div class="q">Var ligger staden</div><h2>${esc(p.name)}?</h2>
          <p class="hint">Klicka på kartan där du tror att staden ligger. Du kan zooma och flytta kartan.</p>
          <button id="btnConfirm" class="primary" disabled>Bekräfta placering</button>`
        : `${timerHtml}<div class="q">${rg.prompt}</div><h2>${esc(p.name)}</h2>
          <p class="hint">Klicka på ${rg.thing} på kartan. Du kan zooma och flytta kartan.</p>
          <button id="btnConfirm" class="primary" disabled>Bekräfta placering</button>`;
      $("#btnConfirm").addEventListener("click", confirmRegion);
    } else if (G.cfg.mode === "country") {
      panel.innerHTML = `${timerHtml}<div class="q">I vilket land ligger huvudstaden</div><h2>${esc(p.capital)}?</h2>
        <p class="hint">Klicka på landet på kartan. Du kan zooma och flytta kartan.</p>
        <button id="btnConfirm" class="primary" disabled>Bekräfta placering</button>`;
      $("#btnConfirm").addEventListener("click", confirmCountry);
    } else if (G.cfg.mode === "pin") {
      panel.innerHTML = `${timerHtml}<div class="q">Var ligger huvudstaden i</div><h2>${esc(p.name)}?</h2>
        <p class="hint">Klicka på kartan där du tror att huvudstaden ligger.</p>
        <button id="btnConfirm" class="primary" disabled>Bekräfta placering</button>`;
      $("#btnConfirm").addEventListener("click", confirmPin);
    } else {
      panel.innerHTML = `${timerHtml}<div class="q">Vilken stad är huvudstad i</div><h2>${esc(p.name)}?</h2>
        <div class="options fresh">${r.options.map((o, k) => `<button data-k="${k}">${esc(o)}</button>`).join("")}</div>
        ${G.cfg.duel && G.cfg.duel.parallel ? '<div class="livebd" id="liveBd"></div>' : ""}`;
      renderLive();
      // Hover/tryckmarkering på den nya frågan först när musen/fingret rör sig igen (annars ser förra svaret "valt" ut)
      const opts = panel.querySelector(".options");
      opts.addEventListener("pointermove", () => opts.classList.remove("fresh"), { once: true });
      panel.querySelectorAll(".options button").forEach((b) =>
        b.addEventListener("click", () => answerChoice(b.textContent, b)));
    }
    if (isRtDuel()) startTimer();
  }

  // Klick på kartan = placera/flytta gissning
  map.on("click", (e) => {
    if (!G || G.phase !== "guess" || G.cfg.mode === "choice") return;
    const ll = [e.lngLat.lng, e.lngLat.lat];
    if (!G.guess) {
      G.guessMarker = addMarker(pinEl("guess"), ll);
    } else {
      G.guessMarker.setLngLat(ll);
    }
    G.guess = ll;
    if (G.cfg.mode === "country") {
      const f = map.queryRenderedFeatures(e.point, { layers: ["land"] })[0];
      G.pick = f ? { id: f.properties.id, name: f.properties.name } : null;
      $("#btnConfirm").textContent = "Bekräfta placering"; // avslöjar inte vilket land du klickat på
    } else if (isRegionMode(G.cfg.mode) && REGION_GAMES[G.cfg.mode].kind === "area") {
      const f = map.queryRenderedFeatures(e.point, { layers: ["reg-fill"] })[0];
      G.pick = f ? { id: f.properties.id, name: f.properties.name } : null;
      // knappen får inte avslöja vilket område du klickat på (annars kan man "känna sig fram" till namnen)
      $("#btnConfirm").textContent = "Bekräfta placering";
    }
    $("#btnConfirm").disabled = false;
  });

  function reveal(p, html, pts, guessLL, opps) {
    G.phase = "reveal";
    G.score += pts;
    $("#hudScore").textContent = G.score;
    if (opps) {
      opps.forEach((o) => { G.duel.scores[o.uid] = (G.duel.scores[o.uid] || 0) + o.pts; });
      renderOppHud();
    }
    const truth = [p.cLon, p.cLat];
    addMarker(pinEl("truth", p.capital ?? p.name), truth);
    const oppLLs = (opps || []).filter((o) => typeof o.lng === "number" && typeof o.lat === "number")
      .map((o) => { const ll = [o.lng, o.lat]; addMarker(pinEl("opp", o.name), ll); return ll; });
    const oppLL = oppLLs.length ? oppLLs : null;
    const last = G.i === G.rounds.length - 1 || (G.cfg.survival && G.lives <= 0);
    // under duell: ställningen hittills efter varje fråga
    if (G.cfg.duel && G.cfg.duel.parallel) pushProgress(); // överlevnad i duell: skicka min ställning
    const live = G.cfg.duel && G.cfg.duel.parallel ? '<div class="livebd" id="liveBd"></div>'
      : opps && isRtDuel() ? `<div class="livebd">${standingsHtml([{ name: "Du", me: true, v: G.score, label: `${G.score}` },
      ...G.cfg.duel.others.map((o) => ({ name: o.name, v: G.duel.scores[o.uid] || 0, label: `${G.duel.scores[o.uid] || 0}`, left: G.duel.dropped.has(o.uid) }))],
    [], "Ställning")}</div>` : "";
    $("#panel").innerHTML = `<div class="q">${p.kicker ? esc(p.kicker) : "Huvudstad i " + esc(p.name)}</div><h2>${esc(p.capital ?? p.name)}</h2>
      <p class="res">${html}</p>${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}${live}
      <button id="btnNext" class="primary">${last ? "Se resultat" : "Nästa →"}</button>`;
    $("#btnNext").addEventListener("click", advance);
    $("#btnNext").focus();
    renderLive();
    if (guessLL || oppLL) {
      const pts2 = [guessLL, ...(oppLL || [])].filter(Boolean);
      const lines = pts2.map((ll) =>
        ({ type: "Feature", properties: { kind: "link" }, geometry: { type: "LineString", coordinates: [ll, truth] } }));
      overlay(lines);
      const b = new maplibregl.LngLatBounds(truth, truth);
      pts2.forEach((ll) => b.extend(ll));
      map.fitBounds(b, { padding: PAD, maxZoom: 7, duration: 800 });
    } else if (p.bboxFit) {
      map.fitBounds(p.bboxFit, { padding: PAD, maxZoom: 6, duration: 800 }); // zooma till rätt stat/landskap
    } else {
      map.easeTo({ center: truth, zoom: Math.max(map.getZoom(), 3.5), duration: 800 });
    }
  }

  function confirmPin() {
    if (G.phase !== "guess" || !G.guess) return;
    const p = G.rounds[G.i].p;
    const d = km(G.guess, [p.cLon, p.cLat]);
    const pts = pointsFor(d);
    G.results.push({ name: p.name, capital: p.capital, pts, km: Math.round(d) });
    const verdict = d < 50 ? "Mitt i prick!" : d < 300 ? "Mycket nära." : d < 1000 ? "Ganska nära." : "Långt ifrån.";
    const okPin = pts >= PIN_OK_PTS;
    let rev = reviewNote(recordResult(p.id, okPin), okPin);
    if (G.cfg.survival) {
      if (okPin) G.correct++;
      else { G.lives--; updateLives(); rev += G.lives > 0 ? '<br><span class="bad">Du förlorade ett liv 💔</span>' : '<br><span class="bad">Sista livet förlorat 💔</span>'; }
    }
    settle(p, `${verdict} Du var <b>${Math.round(d).toLocaleString("sv-SE")} km</b> ifrån · <b>+${pts}</b> poäng${rev}`, pts, G.guess,
      { pts, km: Math.round(d), lng: G.guess[0], lat: G.guess[1] });
  }

  function confirmCountry() {
    if (G.phase !== "guess" || !G.guess) return;
    const p = G.rounds[G.i].p, pick = G.pick;
    const near = INFO[p.id].small && km(G.guess, [p.cLon, p.cLat]) <= COUNTRY_TOLERANCE_KM;
    const ok = (pick && pick.id === p.id) || near;
    const pts = ok ? MAX_PTS : 0;
    const picked = pick ? pick.name : "havet";
    G.results.push({ name: p.name, capital: p.capital, pts, ok, picked });
    const rev = reviewNote(recordResult(p.id, ok), ok);
    setTarget(p.id);
    settle(p, (ok ? `<span class="good">Rätt!</span> <b>+${pts}</b> poäng`
      : `<span class="bad">Fel.</span> Du valde ${esc(picked)}.`) + rev, pts, G.guess,
    { pts, lng: G.guess[0], lat: G.guess[1], picked: String(picked).slice(0, 40) });
  }

  // Kort besked om repetitionen (visas bara i repetitionsläget)
  function reviewNote(e, correct) {
    if (!G.cfg.review) return "";
    if (!correct) return '<br><span class="bad">↺ Dyker upp igen snart.</span>';
    const d = INTERVALS_DAYS[e.box];
    return `<br><span class="good">✓ Klarad</span> – dyker upp igen om ${d} ${d === 1 ? "dag" : "dagar"}.`;
  }

  // Vanligt spel: visa facit direkt. Duell: skicka svaret och vänta på kompisen.
  function settle(p, html, pts, guessLL, answer) {
    if (isRtDuel()) duelFinishRound(p, html, pts, guessLL, answer);
    else reveal(p, html, pts, guessLL);
  }

  function answerChoice(text, btn) {
    if (G.phase !== "guess") return;
    const p = G.rounds[G.i].p;
    const ok = text === p.capital;
    if (G.cfg.race) { raceAnswer(p, ok, text, btn); return; }
    const pts = ok ? MAX_PTS : 0;
    G.phase = "answered";
    clearTimer();
    G.results.push({ name: p.name, capital: p.capital, pts, ok, picked: text });
    const rev = reviewNote(recordResult(p.id, ok), ok);
    document.querySelectorAll(".options button").forEach((b) => {
      b.disabled = true;
      if (b.textContent === p.capital) b.classList.add("right");
    });
    if (!ok) btn.classList.add("wrong");
    // visa resultat efter en kort stund så att svarsfärgerna hinner synas
    setTimeout(() => settle(p, (ok ? `<span class="good">Rätt!</span> <b>+${pts}</b> poäng`
      : `<span class="bad">Fel.</span> Du svarade ${esc(text)}.`) + rev, pts, null, { pts, picked: String(text).slice(0, 40) }), 650);
  }

  function advance() {
    if (G.phase !== "reveal") return;
    G.i++;
    if (G.i >= G.rounds.length || (G.cfg.survival && G.lives <= 0)) finish(); else nextRound();
  }

  /* ---------- Realtidsduell ---------- */
  const DUEL_SECONDS = 30;   // tid att svara per fråga
  const DUEL_WAIT_MAX = 45;  // så länge väntar vi på kompisen innan man kan avsluta
  // Meddelanden visas i det öppna arket (Joina rum / Skapa rum), annars en kort ruta ovanför menyraden
  const duelMsg = (t) => {
    const join = !$("#joinSheet").hidden, create = !$("#createSheet").hidden, bm = $("#barMsg");
    $("#duelMsg").textContent = join ? t || "" : "";
    $("#createMsg").textContent = create ? t || "" : "";
    clearTimeout(bm._t);
    bm.textContent = join || create ? "" : t || "";
    bm.hidden = join || create || !t;
    if (t && !join && !create) bm._t = setTimeout(() => { bm.hidden = true; }, 5000);
  };
  const nameOrDefault = () => nameInp.value.trim().slice(0, 20) || "Spelare";

  cloudReady.then(() => {
    if (!Cloud().enabled || challenge || cloudId) return;
    $("#tabJoin").hidden = false;
    $("#btnDuelCreate").hidden = false;
    const pre = (params.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
    if (pre) {
      $("#duelCode").value = pre;
      $("#joinSub").textContent = "Du har blivit inbjuden till ett rum! Rumskoden är ifylld – kontrollera ditt namn och joina.";
      openJoin();
    }
  });

  /* ---------- Skapa rum: välj spel, område och antal frågor ---------- */
  let cMode = "pin";
  const parallelDuel = (m) => m === "survival" || m === "race"; // spelas i egen takt, alla länder i området
  REGIONS.forEach((r) => $("#cRegion").add(new Option(r, r)));

  function setCMode(m) {
    cMode = m;
    $("#cModeSeg").innerHTML = BEST_MODES.map((x) =>
      `<button type="button" data-cmode="${x}" class="${x === m ? "on" : ""}">${KIND_LABEL[x]}</button>`).join("");
    if (m === "euchoice") $("#cRegion").value = "Europa";
    $("#cRegion").disabled = isRegionMode(m) || m === "euchoice"; // egen karta / låst till Europa
    $("#cRounds").disabled = parallelDuel(m);          // överlevnad och tidsrace spelas tills liven/tiden är slut
  }
  $("#cModeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-cmode]");
    if (b) setCMode(b.dataset.cmode);
  });

  function openCreate() {
    if (!mapReady) return;
    $("#cRegion").value = regionSel.value;
    $("#cRounds").value = roundsSel.value;
    setCMode(BEST_MODES.includes(mode) ? mode : "pin"); // utgår från valet på startskärmen
    $("#createMsg").textContent = "";
    $("#createSheet").hidden = false;
    document.body.classList.add("sheet");
  }
  function closeCreate() {
    $("#createSheet").hidden = true;
    document.body.classList.remove("sheet");
    $("#createMsg").textContent = "";
  }
  $("#btnDuelCreate").addEventListener("click", openCreate);
  $("#btnCreateClose").addEventListener("click", closeCreate);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#createSheet").hidden) closeCreate(); });

  $("#btnCreateGo").addEventListener("click", async () => {
    const btn = $("#btnCreateGo");
    btn.disabled = true;
    duelMsg("Skapar rum…");
    try {
      const cfg = {
        seed: newSeed(), mode: cMode === "euchoice" ? "choice" : cMode,
        region: cMode === "euchoice" ? "Europa" : isRegionMode(cMode) ? WORLD : $("#cRegion").value,
        n: parallelDuel(cMode) ? 10 : parseInt($("#cRounds").value, 10),
      };
      setName(nameInp.value);
      const code = await Cloud().createRoom(cfg, nameOrDefault());
      duelMsg("");
      closeCreate();
      openLobby(code);
    } catch (e) {
      console.warn(e);
      duelMsg("Kunde inte skapa rummet. Har du publicerat de senaste reglerna i Firestore?");
    }
    btn.disabled = false;
  });

  $("#btnDuelJoin").addEventListener("click", async () => {
    if (!mapReady) return;
    const code = $("#duelCode").value.trim().toUpperCase();
    if (code.length !== 5) { duelMsg("Rumskoden har 5 tecken."); return; }
    const btn = $("#btnDuelJoin");
    btn.disabled = true; duelMsg("Går med…");
    try {
      setName($("#joinName").value || nameInp.value);
      const { room, role } = await Cloud().joinRoom(code, nameOrDefault());
      closeJoin();
      duelMsg("");
      if (room.status === "playing") startDuelGame(code, room, role);
      else openLobby(code, role === "host");
    } catch (e) {
      console.warn(e);
      duelMsg(e && e.message === "full" ? `Rummet är fullt (max ${Cloud().ROOM_MAX || 5} spelare).`
        : e && e.message === "started" ? "Spelet i rummet har redan startat."
        : e && e.message === "not-found" ? "Hittade inget rum med den koden." : "Kunde inte gå med i rummet.");
    }
    btn.disabled = false;
  });

  function openJoin() {
    $("#joinName").value = getName();
    $("#joinSheet").hidden = false;
    document.body.classList.add("sheet");
    $("#duelCode").focus();
  }
  function closeJoin() {
    $("#joinSheet").hidden = true;
    document.body.classList.remove("sheet");
    $("#duelMsg").textContent = "";
  }
  $("#tabJoin").addEventListener("click", openJoin);
  $("#btnJoinClose").addEventListener("click", closeJoin);
  $("#duelCode").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#btnDuelJoin").click(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#joinSheet").hidden) closeJoin(); });

  // Spelarna i ett rum, värden först: [{ uid, name }]
  const roomPlayers = (room) => {
    const p = room.players || {};
    return Object.keys(p).map((uid) => ({ uid, name: String(p[uid] || "Spelare").slice(0, 20) }))
      .sort((a, b) => (a.uid === room.hostUid ? -1 : b.uid === room.hostUid ? 1 : a.name.localeCompare(b.name, "sv")));
  };
  const joinNames = (names) => (names.length <= 1 ? names.join("")
    : names.slice(0, -1).join(", ") + " och " + names[names.length - 1]);

  // Lobby: värden ser vilka som anslutit och startar spelet; gäster väntar på att värden startar
  function openLobby(code, isHost = true) {
    $("#start").hidden = true;
    const u = new URL(location.href);
    u.search = ""; u.searchParams.set("room", code);
    const link = u.toString();
    const max = Cloud().ROOM_MAX || 5;
    $("#lobbyCard").innerHTML = `<h1>⚔️ Duell</h1>
      <p class="sub">${isHost ? `Be dina kompisar (upp till ${max - 1} st) skriva in rumskoden – eller skicka länken.`
        : "Du är med i rummet. Spelet börjar när värden startar."}</p>
      <div class="roomcode">${esc(code)}</div>
      <ul class="list" id="lobbyPlayers"></ul>
      <p class="tiny" id="lobbyStatus">${isHost ? "Väntar på att kompisar ska gå med…" : "Väntar på att värden ska starta…"}</p>
      ${isHost ? '<button id="btnLobbyStart" class="primary" disabled>Starta spelet</button>' : ""}
      <button id="btnLobbyShare" class="${isHost ? "secondary" : "primary"}">Skicka inbjudan</button>
      <button id="btnLobbyCancel" class="secondary">${isHost ? "Avbryt" : "Lämna rummet"}</button>`;
    $("#lobby").hidden = false;
    let unsub = () => {};
    $("#btnLobbyCancel").addEventListener("click", () => { unsub(); location.href = location.pathname; });
    if (isHost) {
      $("#btnLobbyStart").addEventListener("click", async () => {
        const btn = $("#btnLobbyStart");
        btn.disabled = true;
        $("#lobbyStatus").textContent = "Startar…";
        try { await Cloud().startRoom(code); } // rummets lyssnare startar spelet för alla
        catch (e) {
          console.warn(e);
          $("#lobbyStatus").textContent = "Kunde inte starta. Har du publicerat de senaste reglerna i Firestore?";
          btn.disabled = false;
        }
      });
    }
    $("#btnLobbyShare").addEventListener("click", async () => {
      const text = `Duell i världens huvudstäder! Rumskod: ${code}`;
      try { if (navigator.share) { await navigator.share({ title: "Världens huvudstäder", text, url: link }); return; } }
      catch { return; }
      try { await navigator.clipboard.writeText(`${text} ${link}`); $("#btnLobbyShare").textContent = "Länk kopierad!"; }
      catch { window.prompt("Kopiera länken och skicka till din kompis:", link); }
    });
    unsub = Cloud().watchRoom(code, (room) => {
      if (!room) return;
      if (room.status === "playing") { unsub(); startDuelGame(code, room, isHost ? "host" : "guest"); return; }
      const ps = roomPlayers(room), me = Cloud().uid;
      $("#lobbyPlayers").innerHTML = ps.map((p) => `<li><span>${p.uid === room.hostUid ? "👑 " : "👤 "}${esc(p.name)}${p.uid === me ? " (du)" : ""}</span>`
        + `<span class="tiny">${p.uid === room.hostUid ? "värd" : "ansluten"}</span></li>`).join("");
      if (isHost) {
        $("#btnLobbyStart").disabled = ps.length < 2;
        $("#btnLobbyStart").textContent = ps.length < 2 ? "Starta spelet" : `Starta spelet (${ps.length} spelare)`;
        $("#lobbyStatus").textContent = ps.length < 2 ? "Väntar på att kompisar ska gå med…"
          : ps.length >= max ? "Rummet är fullt – starta när ni är redo." : "Starta när alla som ska vara med har anslutit.";
      }
    }, () => { $("#lobbyStatus").textContent = "Tappade kontakten med rummet."; });
  }

  function startDuelGame(code, room, role) {
    const me = Cloud().uid;
    // gamla tvåspelarrum (hostUid/guestUid) fungerar också
    const ps = room.players ? roomPlayers(room)
      : [{ uid: room.hostUid, name: room.hostName || "Värd" }, { uid: room.guestUid, name: room.guestName || "Gäst" }].filter((p) => p.uid);
    const others = ps.filter((p) => p.uid !== me);
    const oppName = joinNames(others.map((p) => p.name)).slice(0, 60) || "Kompisen";
    const base = {
      seed: String(room.seed).slice(0, 24),
      region: REGIONS.includes(room.region) ? room.region : WORLD,
      from: "", score: null, cloud: null,
    };
    if (room.mode === "survival" || room.mode === "race") {
      // samma frågor för båda, alla länder i området, var och en i egen takt
      const duel = { code, role, oppName, others, parallel: true };
      begin(room.mode === "survival"
        ? { ...base, mode: "pin", n: 999, survival: true, duel }
        : { ...base, mode: "choice", n: 999, race: true, duel });
      return;
    }
    const n = clamp(parseInt(room.n, 10) || 10, 5, 20);
    if (isRegionMode(room.mode)) {
      // stater/landskap/städer: kartdata laddas först, sedan startar duellen
      ensureRegionData(room.mode)
        .then(() => begin({ ...base, region: WORLD, mode: room.mode, n, duel: { code, role, oppName, others } }))
        .catch((e) => { console.warn(e); duelError("Kunde inte ladda kartdatan för duellen."); });
      return;
    }
    // flervalsduell i Europa räknas som läget "Välj huvudstad Europa" (för namn i historiken och rekord)
    const variant = room.mode === "choice" && base.region === "Europa" ? "euchoice" : undefined;
    begin({ ...base, mode: parseMode(room.mode), n, variant, duel: { code, role, oppName, others } });
  }

  function clearTimer() { if (G && G.timer) { clearInterval(G.timer); G.timer = null; } }
  function startTimer() {
    clearTimer();
    let left = DUEL_SECONDS;
    G.timer = setInterval(() => {
      left--;
      const el = $("#timer");
      if (el) { el.textContent = left + " s"; el.classList.toggle("low", left <= 5); }
      if (left <= 0) { clearTimer(); timeUp(); }
    }, 1000);
  }
  function timeUp() {
    if (!G || G.phase !== "guess") return;
    if (G.cfg.mode !== "choice" && G.guess) { confirmCurrent(); return; }
    const p = G.rounds[G.i].p;
    G.results.push({ name: p.name, capital: p.capital, pts: 0, km: null, ok: false });
    recordResult(p.id, false);
    duelFinishRound(p, '<span class="bad">Tiden gick ut.</span> <b>+0</b> poäng', 0, null, { pts: 0 });
  }

  function duelError(msg) {
    if (!G || G.phase === "done") return;
    $("#panel").hidden = false;
    $("#panel").innerHTML = `<h2>${esc(msg)}</h2><button id="btnErr" class="primary">Avsluta</button>`;
    $("#btnErr").addEventListener("click", () => { location.href = location.pathname; });
  }

  function duelFinishRound(p, html, pts, guessLL, answer) {
    const d = G.duel;
    clearTimer();
    G.phase = "wait";
    d.pending = { p, html, pts, guessLL, i: G.i };
    Cloud().submitAnswer(G.cfg.duel.code, G.i, answer).catch((e) => {
      console.warn(e);
      duelError("Kunde inte skicka ditt svar.");
    });
    const many = G.cfg.duel.others.length > 1;
    $("#panel").innerHTML = `<div class="q">Svar skickat ✓</div><h2 id="waitWho">Väntar…</h2>
      <p class="hint">Facit visas när ${many ? "alla" : "ni båda"} har svarat.</p><div id="waitExtra"></div>`;
    updateWaitText();
    clearTimeout(d.waitTimer);
    d.waitTimer = setTimeout(() => {
      const el = $("#waitExtra");
      if (!el || G.phase !== "wait") return;
      const names = joinNames(missingPlayers().map((o) => o.name));
      el.innerHTML = `<button id="btnAbandon" class="secondary">${esc(names)} svarar inte – fortsätt utan ${many ? "dem" : "kompisen"}</button>`;
      $("#btnAbandon").addEventListener("click", () => {
        missingPlayers().forEach((o) => G.duel.dropped.add(o.uid)); // väntar inte på dem fler gånger
        tryDuelReveal();
      });
    }, DUEL_WAIT_MAX * 1000);
    tryDuelReveal();
  }

  // Motståndare som inte svarat på aktuell fråga (och inte lämnat)
  function missingPlayers() {
    const d = G && G.duel;
    if (!d || !d.pending) return [];
    const got = d.opp[d.pending.i] || {};
    return G.cfg.duel.others.filter((o) => !d.dropped.has(o.uid) && !got[o.uid]);
  }
  function updateWaitText() {
    const el = $("#waitWho");
    if (!el || !G || G.phase !== "wait") return;
    el.textContent = `Väntar på ${joinNames(missingPlayers().map((o) => o.name))}…`;
  }
  // HUD under duell: motståndaren (eller den bästa av flera) och poängen
  function renderOppHud() {
    if (!G || !G.duel || G.duel.parallel) return;
    const others = G.cfg.duel.others;
    const top = others.reduce((a, o) => ((G.duel.scores[o.uid] || 0) > (G.duel.scores[a.uid] || 0) ? o : a), others[0]);
    $("#hudOppName").textContent = others.length === 1 ? top.name : `🥇 ${top.name}`;
    $("#hudOppScore").textContent = G.duel.scores[top.uid] || 0;
  }

  // Skickar mitt slutresultat och visar jämförelsen när kompisen också är klar
  function finishParallel() {
    G.duel.mine = { score: G.score, correct: G.correct };
    Cloud().submitFinal(G.cfg.duel.code, G.duel.mine).catch((e) => console.warn("Kunde inte skicka slutresultat", e));
    pushProgress();
    updateParallelVs();
  }
  function updateParallelVs() {
    const el = $("#duelVs");
    if (!el || !G || G.phase !== "done" || !G.duel || !G.duel.mine) return;
    const surv = !!G.cfg.survival, others = G.cfg.duel.others;
    const val = (r) => (surv ? r.correct * 1e6 + r.score : r.score);
    const fmt = (r) => (surv ? `${r.correct} ${r.correct === 1 ? "land" : "länder"}` : `${r.score} poäng`);
    const waiting = others.filter((o) => !G.duel.finals[o.uid]);
    const rows = [{ name: "Du", me: true, r: G.duel.mine }, ...others.filter((o) => G.duel.finals[o.uid]).map((o) => ({ name: o.name, r: G.duel.finals[o.uid] }))];
    $("#duelBoard").innerHTML = standingsHtml(rows.map((x) => ({ name: x.name, me: x.me, v: val(x.r), label: fmt(x.r) })), waiting);
    if (waiting.length) {
      el.innerHTML = `⏳ Väntar på att ${esc(joinNames(waiting.map((o) => o.name)))} ska bli klar…`;
      return;
    }
    const res = placeOf(val(G.duel.mine), others.map((o) => val(G.duel.finals[o.uid])));
    if (!G.duel.logged) { G.duel.logged = true; patchHistory(G.histT, { w: res.w }); }
    el.innerHTML = res.text(esc(G.cfg.duel.oppName), others.length);
  }

  // Ställning under spelets gång i överlevnad/tidsrace (duell): min poäng nu + andras senast skickade
  function renderLive() {
    const el = $("#liveBd");
    if (!el || !G || !G.duel || !G.duel.parallel) return;
    const surv = !!G.cfg.survival;
    const val = (r) => (surv ? r.correct * 1e6 + r.score : r.score);
    const fmt = (r, done) => (surv ? `${r.correct} ${r.correct === 1 ? "land" : "länder"}` : `${r.score} p`) + (done ? " ✓" : "");
    const me = { score: G.score, correct: G.correct };
    const rows = [{ name: "Du", me: true, v: val(me), label: fmt(me, G.phase === "done") },
      ...G.cfg.duel.others.map((o) => {
        const r = G.duel.finals[o.uid] || G.duel.progress[o.uid] || { score: 0, correct: 0 };
        return { name: o.name, v: val(r), label: fmt(r, !!(G.duel.finals[o.uid] || r.done)) };
      })];
    el.innerHTML = standingsHtml(rows, [], "Ställning");
  }
  // Skickar min ställning (högst en gång per sekund, sista värdet kommer alltid fram)
  function pushProgress() {
    const d = G && G.duel;
    if (!d || !d.parallel || !Cloud().submitProgress) return;
    renderLive();
    if (d.progT) { d.progDirty = true; return; }
    const send = () => {
      d.progDirty = false;
      Cloud().submitProgress(G.cfg.duel.code, { score: G.score, correct: G.correct, done: G.phase === "done" }).catch(() => {});
      d.progT = setTimeout(() => { d.progT = null; if (d.progDirty) send(); }, 1000);
    };
    send();
  }

  // Placering: min poäng mot motståndarnas. w = "w" (ensam etta), "d" (delad etta) eller "l".
  function placeOf(mine, opps) {
    const better = opps.filter((v) => v > mine).length, same = opps.filter((v) => v === mine).length;
    const w = better ? "l" : same ? "d" : "w", place = better + 1, n = opps.length + 1;
    return {
      w, place,
      text: (who, k) => (k === 1
        ? (w === "w" ? `🏆 Du vann duellen mot ${who}!` : w === "d" ? `🤝 Oavgjort mot ${who}.` : `😅 ${who} vann.`)
        : (w === "w" ? `🏆 Du vann! Bäst av ${n} spelare.` : w === "d" ? `🤝 Delad förstaplats av ${n} spelare.`
          : `Du kom på ${place}:e plats av ${n}.`)),
    };
  }
  // Duellens topplista (alla spelare i rummet), i samma stil som de vanliga topplistorna
  function standingsHtml(rows, waiting = [], title = "🏆 Topplista – duellen") {
    const sorted = [...rows].sort((a, b) => b.v - a.v);
    const medal = (pl) => (pl === 1 ? "🥇" : pl === 2 ? "🥈" : pl === 3 ? "🥉" : String(pl));
    return `<h3>${esc(title)}</h3><ol class="board">${sorted.map((x) => {
      const pl = sorted.filter((y) => y.v > x.v).length + 1;
      return `<li class="${x.me ? "me" : ""}"><span class="rk">${medal(pl)}</span><span class="nm">${esc(x.name)}${x.left ? " (lämnade)" : ""}</span>`
        + `<span class="pts">${esc(x.label)}</span></li>`;
    }).join("")}${waiting.map((o) => `<li><span class="rk">⏳</span><span class="nm">${esc(o.name)}</span><span class="pts">spelar…</span></li>`).join("")}</ol>`;
  }

  function tryDuelReveal() {
    const d = G && G.duel;
    if (!d || !d.pending || G.phase !== "wait") return;
    if (missingPlayers().length) return;
    const pd = d.pending, got = d.opp[pd.i] || {};
    d.pending = null;
    clearTimeout(d.waitTimer);
    const opps = G.cfg.duel.others.filter((o) => got[o.uid])
      .map((o) => ({ ...got[o.uid], uid: o.uid, name: o.name, pts: Number(got[o.uid].pts) || 0 }));
    if (G.results[pd.i] && opps.length === 1) G.results[pd.i].opp = opps[0].pts;
    const oppLine = opps.map((o) => `<br>${esc(o.name)}: <b>+${o.pts}</b> poäng`).join("");
    reveal(pd.p, pd.html + oppLine, pd.pts, pd.guessLL, opps);
  }

  /* ---------- Slutskärm ---------- */
  let endUnsub = () => {};

  // Tillbaka till huvudmenyn (startskärmen där man väljer spel). Öppnades appen via en länk
  // laddas sidan om utan länkparametrar, annars återställs bara vyn.
  function toMainMenu() {
    if (["c", "seed", "room", "friend"].some((k) => params.get(k))) { location.href = location.pathname + "?menu=1"; return; }
    try { endUnsub(); } catch { /* ignorera */ }
    endUnsub = () => {};
    if (G) {
      G.phase = "done"; // så att kartklick inte placerar nålar efter att man lämnat spelet
      clearTimer();
      clearInterval(G.raceTimer);
      clearMarkers();
      if (G.duel) { clearTimeout(G.duel.waitTimer); if (G.duel.unsub) G.duel.unsub(); }
    }
    setTarget("");
    hideRegions();
    ["#end", "#panel", "#hud", "#lobby", "#profile", "#privacy"].forEach((s) => { $(s).hidden = true; });
    ["#hudOpp", "#hudLives", "#hudTime", "#hudBack"].forEach((s) => { $(s).hidden = true; });
    $("#start").hidden = false;
    showBest();
    updateBoardBtn();
    map.easeTo({ center: [10, 25], zoom: 1.4, duration: 600 });
  }
  // Topplista/ställning. Topplistor har val Veckan | Alltid, och (för inloggade) Alla | Kompisar.
  let boardScope = store.get("wc.boardScope") === "friends" ? "friends" : "all";
  let boardPeriod = store.get("wc.boardPeriod") === "all" ? "all" : "week";
  function renderBoard(el, ref) {
    const isBoard = ref.kind === "board";
    const canScope = (isBoard || ref.kind === "daily") && acct.signedIn;
    let unsub = () => {}, dead = false, scope = canScope ? boardScope : "all", period = isBoard ? boardPeriod : "all";
    const seg = (attr, cur, items) => `<div class="seg boardtabs">${items.map(([v, label]) =>
      `<button type="button" data-${attr}="${v}" class="${cur === v ? "on" : ""}">${label}</button>`).join("")}</div>`;
    const draw = (rows) => {
      if (dead) return;
      const title = (ref.title || (ref.kind === "daily" ? "Dagens topplista" : "Ställning")) + (isBoard && period === "week" ? " (veckan)" : "");
      const tabs = (isBoard ? seg("p", period, [["week", "Veckan"], ["all", "Alltid"]]) : "")
        + (canScope ? seg("s", scope, [["all", "Alla"], ["friends", "Kompisar"]]) : "");
      const list = rows.length
        ? `<ol class="board">${rows.map((r, i) => `<li class="${r.uid === Cloud().uid ? "me" : ""}">
            <span class="rk">${i + 1}</span><span class="nm">${esc(r.name || "Anonym")}</span>
            <span class="pts">${Number(r.score) || 0}</span></li>`).join("")}</ol>`
        : `<p class="tiny">${scope === "friends" ? "Inga kompisresultat än." : "Inga resultat än."}</p>`;
      el.innerHTML = `<h3>${esc(title)}</h3>${tabs}${list}`;
      el.querySelectorAll("button[data-s]").forEach((b) => b.addEventListener("click", () => {
        boardScope = scope = b.dataset.s === "friends" ? "friends" : "all";
        store.set("wc.boardScope", boardScope);
        start();
      }));
      el.querySelectorAll("button[data-p]").forEach((b) => b.addEventListener("click", () => {
        boardPeriod = period = b.dataset.p === "all" ? "all" : "week";
        store.set("wc.boardPeriod", boardPeriod);
        start();
      }));
    };
    const start = () => {
      unsub();
      const eff = isBoard && period === "week" ? { ...ref, id: `${ref.id}-w${weekKey()}` } : ref;
      const opts = scope === "friends" ? { uids: [...friends.map((f) => f.uid), Cloud().uid].filter(Boolean) } : {};
      unsub = Cloud().watchBoard(eff, draw, () => {
        if (!dead) el.innerHTML = '<p class="tiny">Kunde inte hämta ställningen.</p>';
      }, opts);
    };
    el.innerHTML = '<p class="tiny">Hämtar ställning…</p>';
    start();
    return () => { dead = true; unsub(); };
  }

  // Sparar resultatet online. Solospel blir en delbar utmaning (?c=ID) med live-ställning.
  async function syncCloud() {
    const board = $("#board"), shareBtn = $("#btnShare");
    if (!Cloud().enabled) return;
    let ref = G.cfg.cloud;
    try {
      if (!ref) {
        const id = await Cloud().createChallenge(G.cfg, G.name);
        ref = G.cfg.cloud = { kind: "challenge", id };
        patchHistory(G.histT, { ref: { k: "c", id } });
        const u = new URL(location.href);
        u.search = "";
        u.searchParams.set("c", id);
        G.cloudLink = u.toString();
      }
      try {
        await Cloud().submitResult(ref, { name: G.name, score: G.score, details: G.results.map((r) => r.pts) });
      } catch (e) {
        console.warn("Resultatet sparades inte (redan inskickat?)", e);
        $("#boardNote").textContent = "Ditt första resultat i den här utmaningen är det som räknas.";
      }
      endUnsub = renderBoard(board, ref);
    } catch (e) {
      console.warn("Online-sparning misslyckades", e);
      board.innerHTML = '<p class="tiny">Kunde inte spara online – en länk med seed används istället.</p>';
    }
    if (shareBtn) shareBtn.disabled = false;
  }

  // Skickar in rekordet (om bättre än ditt tidigare) och visar topplistan
  async function syncBoard(boxSel = "#board", noteSel = "#boardNote", readOnly = false) {
    if (!Cloud().enabled) return;
    // Poänglistor (alla lägen utom repetition): per läge och område, bara spel med 10 frågor (utom överlevnad/tidsrace)
    const c = G.cfg;
    const sk = c.survival ? "survival" : c.race ? "race" : c.variant === "euchoice" ? "euchoice" : c.mode;
    const ref = boardRef(sk, sk === "euchoice" ? "Europa" : isRegionMode(sk) ? WORLD : c.region);
    const score = G.cfg.survival ? G.correct : G.score;
    try {
      if (score > 0 && !readOnly) {
        const name = G.name || "Spelare", wid = `${ref.id}-w${weekKey()}`;
        const [all, wk] = await Promise.all([Cloud().submitBoardScore(ref.id, name, score), Cloud().submitBoardScore(wid, name, score)]);
        rememberBoard(wid);
        $(noteSel).textContent = all.updated ? "Nytt rekord på topplistan! 🏆" : wk.updated ? "Nytt veckorekord! 🏆"
          : `Ditt bästa på topplistan är ${all.best}.`;
      }
    } catch (e) {
      console.warn("Kunde inte skicka in till topplistan", e);
      $(noteSel).textContent = "Kunde inte skicka in resultatet till topplistan.";
    }
    const prevUnsub = endUnsub, u = renderBoard($(boxSel), ref);
    endUnsub = () => { prevUnsub(); u(); };
  }

  // Topplista från startskärmen
  function showLeaderboard(ref) {
    $("#start").hidden = true;
    $("#endCard").innerHTML = `<h1>🏆 Topplista</h1><div id="board"></div>
      <button id="btnBack" class="secondary">Huvudmeny</button>`;
    $("#end").hidden = false;
    const unsub = renderBoard($("#board"), ref);
    $("#btnBack").addEventListener("click", () => { unsub(); $("#end").hidden = true; $("#start").hidden = false; });
  }
  $("#btnBoard").addEventListener("click", () => {
    if (mode === "survival" || mode === "race") showLeaderboard(boardRef(mode, regionSel.value));
    else if (SCORE_BOARDS.includes(mode)) showLeaderboard(boardRef(mode, mode === "euchoice" ? "Europa" : isRegionMode(mode) ? WORLD : regionSel.value));
  });
  function updateBoardBtn() {
    $("#btnBoard").hidden = !(Cloud().enabled && !challenge && (mode === "survival" || mode === "race" || SCORE_BOARDS.includes(mode)));
  }
  cloudReady.then(updateBoardBtn);

  function showBoardOnly(ref, score) {
    $("#start").hidden = true;
    $("#endCard").innerHTML = `<h1>Du har redan spelat idag</h1>
      <p class="sub">Din poäng i dagens utmaning: <b>${score}</b>. Kom tillbaka imorgon för en ny!</p>
      <div id="board"></div>
      <button id="btnAgain" class="secondary">Huvudmeny</button>`;
    $("#end").hidden = false;
    $("#btnAgain").addEventListener("click", toMainMenu);
    endUnsub = renderBoard($("#board"), ref);
  }

  function challengeLink() {
    if (G.cloudLink) return G.cloudLink;
    const c = G.cfg, u = new URL(location.href);
    u.search = "";
    u.searchParams.set("seed", c.seed);
    u.searchParams.set("r", c.region);
    u.searchParams.set("m", c.mode);
    u.searchParams.set("n", String(G.rounds.length));
    if (G.name) u.searchParams.set("from", G.name);
    u.searchParams.set("fs", String(G.score));
    return u.toString();
  }

  function finish() {
    G.phase = "done";
    clearTimer();
    clearInterval(G.raceTimer);
    $("#hudBack").hidden = true;
    $("#hudTime").hidden = true;
    $("#hudLives").hidden = true;
    if (G.duel && !G.duel.parallel) { clearTimeout(G.duel.waitTimer); if (G.duel.unsub) G.duel.unsub(); }
    $("#hudOpp").hidden = true;
    clearMarkers();
    setTarget("");
    hideRegions();
    $("#panel").hidden = true;
    $("#hud").hidden = true;
    map.easeTo({ center: [10, 25], zoom: 1.4, duration: 800 });

    logGame();
    if (G.cfg.cloud && G.cfg.cloud.kind === "daily") markDailyDone();
    const max = G.rounds.length * MAX_PTS;
    const pct = G.score / max;
    const rank = pct > 0.9 ? "Geografimästare 🏆" : pct > 0.7 ? "Kartkunnig 🧭" : pct > 0.45 ? "På god väg 🌱" : "Nybörjare – öva mer! 📚";
    const key = "wc.best." + (G.cfg.variant || G.cfg.mode);
    const prev = parseInt(store.get(key) || "0", 10);
    let isBest = !G.cfg.review && !G.cfg.survival && G.score > prev && G.rounds.length === 10;
    if (isBest) store.set(key, String(G.score));
    if (G.cfg.race) {
      const rKey = "wc.best.race";
      isBest = G.score > parseInt(store.get(rKey) || "0", 10);
      if (isBest) store.set(rKey, String(G.score));
    }
    if (G.cfg.survival) {
      const sKey = "wc.best.survival";
      const sPrev = parseInt(store.get(sKey) || "0", 10);
      isBest = G.correct > sPrev;
      if (isBest) store.set(sKey, String(G.correct));
    }

    let vs = "";
    let title = rank;
    const sm = (t) => `<small style="font-size:18px;color:var(--muted)"> ${t}</small>`;
    const bigScore = G.cfg.survival ? `${G.correct}${sm("länder klarade")}`
      : G.cfg.race ? `${G.score}${sm("poäng")}` : `${G.score}${sm("/ " + max)}`;
    if (G.cfg.race) {
      title = "Tiden är ute! ⏱";
      vs = `<div class="vs">Du svarade rätt på <b>${G.correct}</b> av ${G.results.length} frågor.</div>`;
    } else if (G.cfg.survival) {
      title = G.rounds.length > 0 && G.i >= G.rounds.length && G.lives > 0 ? "Alla länder klarade! 🏆" : "Slut på liv 💔";
      vs = `<div class="vs">Du klarade <b>${G.correct}</b> av ${G.results.length} besvarade länder (${G.score} poäng).</div>`;
    } else if (G.cfg.review) {
      const ok = G.results.filter((r) => (G.cfg.mode === "pin" ? r.pts >= PIN_OK_PTS : r.ok)).length;
      const left = statsSummary().due;
      title = "Repetition klar 🔁";
      vs = `<div class="vs">Du klarade <b>${ok}</b> av ${G.results.length}. ` +
        (left ? `${left} länder återstår att repetera.` : "Inget mer att repetera just nu 🎉") + "</div>";
    } else if (G.cfg.duel && !G.cfg.duel.parallel) {
      const others = G.cfg.duel.others, sc = (o) => G.duel.scores[o.uid] || 0;
      const res = placeOf(G.score, others.map(sc));
      const table = standingsHtml([{ name: "Du", me: true, v: G.score, label: `${G.score}` },
        ...others.map((o) => ({ name: o.name, v: sc(o), label: `${sc(o)}`, left: G.duel.dropped.has(o.uid) }))]);
      vs = `<div class="vs">${res.text(esc(G.cfg.duel.oppName), others.length)}</div><div id="duelBoard">${table}</div>`;
    } else if (G.cfg.score != null) {
      const who = G.cfg.from || "din kompis";
      vs = G.score > G.cfg.score ? `<div class="vs">🎉 Du vann mot ${esc(who)}! (${G.score} mot ${G.cfg.score})</div>`
        : G.score === G.cfg.score ? `<div class="vs">🤝 Oavgjort mot ${esc(who)} (${G.score} poäng).</div>`
        : `<div class="vs">😅 ${esc(who)} vann med ${G.cfg.score} mot dina ${G.score}. Dags för revansch?</div>`;
    }
    if (G.cfg.duel && G.cfg.duel.parallel) vs += '<div class="vs" id="duelVs"></div><div id="duelBoard"></div>';
    const rows = G.results.map((r) => {
      const detail = G.cfg.mode === "pin" || G.cfg.mode === "stader" ? (r.km == null ? "–" : `${r.km.toLocaleString("sv-SE")} km`) : r.ok ? "✓" : "✗";
      const opp = isRtDuel() && G.cfg.duel.others.length === 1 ? `<span class="opp">${r.opp ?? "–"}</span>` : "";
      return `<li><span>${esc(r.name)}${r.capital ? " – " + esc(r.capital) : ""}</span><span>${detail}</span><span class="pts">${r.pts}</span>${opp}</li>`;
    }).join("");

    $("#endCard").innerHTML = `<h1>${esc(title)}</h1>
      <div class="score-big">${bigScore}</div>
      ${isBest ? '<p class="res good">Nytt personligt rekord!</p>' : ""}${vs}
      <ul class="list">${rows}</ul>
      <div id="board"></div><p id="boardNote" class="tiny"></p>
      <div id="board2"></div><p id="boardNote2" class="tiny"></p>
      <button id="btnShare" class="primary" ${Cloud().enabled ? "disabled" : ""}>${G.cfg.score != null || (G.cfg.cloud && G.cfg.cloud.kind === "challenge") ? "Skicka revansch" : "Utmana en kompis"}</button>
      <button id="btnAgain" class="secondary">Huvudmeny</button>`;
    $("#end").hidden = false;
    if (G.cfg.duel || G.cfg.review || G.cfg.survival || G.cfg.race || isRegionMode(G.cfg.mode)) {
      $("#btnShare").hidden = true;
      if (G.cfg.duel && !G.cfg.review) {
        $("#boardNote").hidden = true;
        syncBoard("#board", "#boardNote", true); // duellens poäng skickas inte in, men topplistan visas
      } else if (G.cfg.duel || G.cfg.review || (isRegionMode(G.cfg.mode) && G.rounds.length !== 10)) $("#boardNote").hidden = true;
      else syncBoard();
      if (G.cfg.duel && G.cfg.duel.parallel) finishParallel();
    }
    else {
      if (G.cfg.cloud && G.cfg.cloud.kind === "daily") $("#btnShare").hidden = true;
      const own = !G.cfg.cloud && G.cfg.score == null && !G.cfg.ids; // eget spel, inte en kompis utmaning eller dagens
      syncCloud();
      if (own && G.rounds.length === 10) syncBoard("#board2", "#boardNote2");
    }
    $("#btnAgain").addEventListener("click", toMainMenu);
    $("#btnShare").addEventListener("click", async () => {
      const link = challengeLink();
      const text = `Kan du slå mig på världens huvudstäder? Jag fick ${G.score} poäng.`;
      try {
        if (navigator.share) { await navigator.share({ title: "Världens huvudstäder", text, url: link }); return; }
      } catch { /* användaren avbröt */ return; }
      try {
        await navigator.clipboard.writeText(`${text} ${link}`);
        $("#btnShare").textContent = "Länk kopierad – klistra in i chatten!";
      } catch {
        window.prompt("Kopiera länken och skicka till din kompis:", link);
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !G) return;
    if (G.phase === "reveal") advance();
    else if (G.phase === "guess" && G.cfg.mode !== "choice" && G.guess) confirmCurrent();
  });

  // Exponera för felsökning/test
  /* ---------- Startbild och välkomstskärm ---------- */
  // Startbild: en gul prick hoppar mellan stora huvudstäder på den riktiga kartan, sedan (första gången)
  // ett val mellan Google-inloggning och anonymt spel. Hoppas över när appen öppnas via en länk.
  const SPLASH_CITIES = [
    ["Tokyo", 139.77, 35.68], ["Peking", 116.4, 39.9], ["New Delhi", 77.2, 28.6], ["Moskva", 37.6, 55.75],
    ["Kairo", 31.24, 30.04], ["Kinshasa", 15.3, -4.32], ["London", -0.12, 51.5], ["Washington D.C.", -77.04, 38.9],
    ["Mexico City", -99.13, 19.43], ["Buenos Aires", -58.38, -34.6],
  ];
  const SPLASH_HOPS = 3, HOP_MS = 1000, HOLD_MS = 700;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const introLinks = ["c", "seed", "room", "friend", "menu"].some((k) => params.get(k));
  if (params.get("menu")) history.replaceState(null, "", location.pathname);
  let introDone = false, splashDone = false, hopMarker = null, splashRaf = 0;

  function clearHop() {
    if (hopMarker) { hopMarker.remove(); hopMarker = null; }
    overlay([]);
    try { map.setPaintProperty("trail", "line-opacity", 0.9); } catch { /* stilen är inte laddad än */ }
  }

  function endIntro() {
    if (introDone) return;
    introDone = true;
    splashDone = true;
    cancelAnimationFrame(splashRaf);
    clearHop();
    $("#splash").hidden = true;
    $("#welcome").hidden = true;
    $("#start").hidden = false;
    map.easeTo({ center: [10, 25], zoom: 1.4, duration: 600 });
  }

  // Efter startbilden: inloggningsskärm för den som inte är inloggad, annars direkt till huvudmenyn
  async function finishSplash() {
    if (splashDone) return;
    splashDone = true;
    cancelAnimationFrame(splashRaf);
    await Promise.race([acctReady, sleep(2500)]); // startbilden ligger kvar tills vi vet om inloggning behövs
    if (Cloud().enabled && acct.signedIn) store.set("wc.welcomed", "google");
    $("#splash").hidden = true;
    if (Cloud().enabled && !acct.signedIn) { // utloggad/anonym: alltid via inloggningsskärmen; inloggad: direkt till huvudmenyn
      $("#welcome").hidden = false;
      $("#btnWelcomeGoogle").focus();
    } else endIntro();
  }

  $("#btnWelcomeAnon").addEventListener("click", () => { store.set("wc.welcomed", "anon"); endIntro(); });
  $("#btnWelcomeEmail").addEventListener("click", async () => {
    const a = await askLogin();
    if (!a) return;
    acct = a;
    renderAcct();
    store.set("wc.welcomed", "login");
    endIntro();
    await syncStats();
    await loadFriends();
  });
  $("#btnWelcomeGoogle").addEventListener("click", async () => {
    const btn = $("#btnWelcomeGoogle"), msg = $("#welcomeMsg");
    btn.disabled = true;
    msg.textContent = "";
    try {
      acct = await Cloud().signInGoogle();
      renderAcct();
      store.set("wc.welcomed", "google");
      endIntro();
      await syncStats();
      await loadFriends();
    } catch (e) {
      console.warn(e);
      const c = e && e.code;
      msg.textContent = c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request" ? ""
        : c === "auth/popup-blocked" ? "Webbläsaren blockerade popup-fönstret. Tillåt popups och försök igen."
        : c === "auth/unauthorized-domain" ? "Den här adressen är inte godkänd för inloggning."
        : "Inloggningen misslyckades. Du kan spela anonymt och logga in senare.";
      btn.disabled = false;
    }
  });

  function runSplash() {
    $("#start").hidden = true;
    $("#splash").hidden = false;
    $("#splash").addEventListener("click", finishSplash);
    setTimeout(finishSplash, 20000); // nödutgång om kartan aldrig laddas
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const begin = () => {
      if (splashDone) return;
      map.resize(); // säkerställ rätt storlek innan vi räknar ut vyn
      // Vyn anpassas efter städerna som besöks (kartan kan inte visa hela världen på en smal, hög telefonskärm)
      const route = SPLASH_CITIES.slice(0, SPLASH_HOPS + 1);
      const b = new maplibregl.LngLatBounds([route[0][1], route[0][2]], [route[0][1], route[0][2]]);
      route.forEach((c) => b.extend([c[1], c[2]]));
      map.fitBounds(b, { padding: { top: 110, bottom: 270, left: 52, right: 52 }, duration: 0, maxZoom: 3.4 });
      const el = document.createElement("div");
      el.className = "hopdot";
      el.innerHTML = '<span class="ring"></span><span class="core"></span><span class="hoplbl"></span>';
      const first = SPLASH_CITIES[0];
      hopMarker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([first[1], first[2]]).addTo(map);
      const lbl = el.querySelector(".hoplbl");
      const dots = [...document.querySelectorAll("#splash .splash-dots span")];
      let key = "";
      const arrive = (id, name) => { // visa ring + namn (startar om animationen)
        if (key === id) return;
        key = id;
        lbl.textContent = name;
        el.classList.remove("arrived");
        void el.offsetWidth;
        el.classList.add("arrived");
      };
      const hopping = () => { if (key !== "hop") { key = "hop"; el.classList.remove("arrived"); } };
      if (reduce) { arrive("0", first[0]); setTimeout(finishSplash, 1800); return; }

      const total = HOLD_MS + SPLASH_HOPS * (HOP_MS + HOLD_MS), t0 = performance.now();
      // båge mellan två städer: kvadratisk Bézier med kontrollpunkten lyft norrut
      const arc = (a, b, t) => {
        const mx = (a[1] + b[1]) / 2, my = (a[2] + b[2]) / 2 + Math.hypot(b[1] - a[1], b[2] - a[2]) * 0.3, u = 1 - t;
        return [u * u * a[1] + 2 * u * t * mx + t * t * b[1], u * u * a[2] + 2 * u * t * my + t * t * b[2]];
      };
      const frame = (now) => {
        if (splashDone) return;
        const el0 = now - t0;
        if (el0 >= total) { finishSplash(); return; }
        if (el0 < HOLD_MS) { arrive("0", first[0]); dots.forEach((d, j) => d.classList.toggle("on", j === 0)); }
        else {
          const rel = el0 - HOLD_MS, k = Math.floor(rel / (HOP_MS + HOLD_MS)), r = rel - k * (HOP_MS + HOLD_MS);
          const a = SPLASH_CITIES[k], b = SPLASH_CITIES[k + 1];
          dots.forEach((d, j) => d.classList.toggle("on", j === Math.min(k, dots.length - 1)));
          if (r < HOP_MS) {
            hopping();
            const t = r / HOP_MS, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            const pts = [];
            for (let s = 0; s <= 24; s++) pts.push(arc(a, b, (e * s) / 24));
            overlay([{ type: "Feature", properties: { kind: "trail" }, geometry: { type: "LineString", coordinates: pts } }]);
            map.setPaintProperty("trail", "line-opacity", 0.9);
            hopMarker.setLngLat(arc(a, b, e));
          } else {
            const s = (r - HOP_MS) / HOLD_MS;
            hopMarker.setLngLat([b[1], b[2]]);
            arrive("a" + k, b[0]);
            map.setPaintProperty("trail", "line-opacity", 0.9 * (1 - s));
          }
        }
        splashRaf = requestAnimationFrame(frame);
      };
      splashRaf = requestAnimationFrame(frame);
    };
    if (mapReady) begin(); else map.once("load", begin);
  }
  if (!introLinks) runSplash();

  // Sidan scrollar som dokument (som Fickkompassen): när en skärm visas börjar den överst
  const topObserver = new MutationObserver((muts) => {
    for (const m of muts) if (!m.target.hidden && !m.target.id.endsWith("Sheet")) window.scrollTo(0, 0);
  });
  document.querySelectorAll(".screen").forEach((el) => topObserver.observe(el, { attributes: true, attributeFilter: ["hidden"] }));

  /* ---------- Installera som app (PWA) ---------- */
  let installEvent = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; $("#btnInstall").hidden = false; });
  window.addEventListener("appinstalled", () => { installEvent = null; $("#btnInstall").hidden = true; });
  $("#btnInstall").addEventListener("click", async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch { /* ignorera */ }
    installEvent = null;
    $("#btnInstall").hidden = true;
  });
  // iPhone/iPad har ingen installationsknapp i webbläsaren – visa en kort instruktion
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (isIos && !standalone) $("#iosTip").hidden = false;

  $("#hudBack").addEventListener("click", () => {
    if (!G || G.phase === "done") { toMainMenu(); return; }
    const daily = G.cfg.cloud && G.cfg.cloud.kind === "daily";
    const text = daily ? "Avsluta dagens utmaning och gå till huvudmenyn? Dina svar sparas inte, och du kan spela den igen i dag."
      : G.cfg.duel ? "Lämna duellen och gå till huvudmenyn? Din kompis blir kvar i rummet."
      : "Avsluta spelet och gå till huvudmenyn? Dina svar i det här spelet sparas inte.";
    if (!window.confirm(text)) return;
    toMainMenu();
  });

  window.__wc = { get G() { return G; }, map, km, pointsFor, handleInvite, loadFriends, buildRounds, checkDailyPlayed };
})();
