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
    mode: params.get("m") === "choice" ? "choice" : "pin",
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
      sources: { world: { type: "geojson", data: WORLD_DATA }, overlay: { type: "geojson", data: emptyFC } },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": COLORS.ocean } },
        { id: "land", type: "fill", source: "world", paint: { "fill-color": COLORS.land } },
        { id: "borders", type: "line", source: "world", paint: { "line-color": COLORS.border, "line-width": 0.7 } },
        { id: "target", type: "fill", source: "world", filter: ["==", ["get", "id"], ""],
          paint: { "fill-color": COLORS.target, "fill-opacity": 0.9 } },
        { id: "ring", type: "circle", source: "overlay", filter: ["==", ["get", "kind"], "ring"],
          paint: { "circle-radius": 18, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": COLORS.target, "circle-stroke-width": 3 } },
        { id: "link", type: "line", source: "overlay", filter: ["==", ["get", "kind"], "link"],
          paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 2] } },
      ],
    },
    center: [10, 25], zoom: 1.4, minZoom: 0.8, maxZoom: 9, dragRotate: false, touchPitch: false,
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "Kartdata: Natural Earth" }));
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
  const PAD = { top: 80, bottom: 230, left: 24, right: 24 };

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

  function setMode(m) {
    mode = m;
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    showBest();
  }
  document.querySelectorAll("#modeSeg button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

  function showBest() {
    const b = parseInt(store.get("wc.best." + mode) || "0", 10);
    $("#best").textContent = b ? `Ditt rekord (${mode === "pin" ? "kartläge" : "flervalsläge"}): ${b} poäng` : "";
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
          mode: c.mode === "choice" ? "choice" : "pin",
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
  cloudReady.then(() => { if (Cloud().enabled && !challenge && !cloudId) $("#daily").hidden = false; });
  $("#btnDaily").addEventListener("click", async () => {
    if (!mapReady) return;
    const date = utcDate(), ref = { kind: "daily", id: date };
    const btn = $("#btnDaily");
    btn.disabled = true;
    try {
      const mine = await Cloud().getMyResult(ref);
      if (mine) { showBoardOnly(ref, mine.score); btn.disabled = false; return; }
    } catch { /* gå vidare och låt spelaren spela */ }
    btn.disabled = false;
    begin({ seed: "daily-" + date, region: WORLD, mode: "pin", n: 10, from: "", score: null, cloud: ref });
  });

  /* ---------- Spelet ---------- */
  let G = null;

  function buildRounds(cfg) {
    const rng = mulberry32(xmur3(`${cfg.seed}|${cfg.region}|${cfg.n}`));
    const pool = FEATS.filter((f) => cfg.region === WORLD || f.properties.continent === cfg.region);
    const picks = shuffle(pool, rng).slice(0, Math.min(cfg.n, pool.length));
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

  function startGame() {
    if (!mapReady || !challengeReady) return;
    begin(challenge
      ? { ...challenge }
      : { seed: newSeed(), region: regionSel.value, mode, n: parseInt(roundsSel.value, 10), from: "", score: null, cloud: null });
  }

  function begin(cfg) {
    const name = nameInp.value.trim().slice(0, 20);
    store.set("wc.name", name);
    G = { cfg, name, rounds: buildRounds(cfg), i: 0, score: 0, results: [], phase: "idle", guess: null, markers: [] };
    $("#start").hidden = true;
    $("#end").hidden = true;
    $("#hud").hidden = false;
    $("#hudTotal").textContent = G.rounds.length;
    nextRound();
  }
  $("#btnStart").addEventListener("click", startGame);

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
    setTarget(p.id);
    if (INFO[p.id].small) {
      const [w, s, e, n] = INFO[p.id].bbox;
      overlay([{ type: "Feature", properties: { kind: "ring" }, geometry: { type: "Point", coordinates: [(w + e) / 2, (s + n) / 2] } }]);
    }
    map.fitBounds(viewFor(p.id), { padding: PAD, maxZoom: 6, duration: 700 });

    const panel = $("#panel");
    panel.hidden = false;
    if (G.cfg.mode === "pin") {
      panel.innerHTML = `<div class="q">Var ligger huvudstaden i</div><h2>${esc(p.name)}?</h2>
        <p class="hint">Klicka på kartan där du tror att huvudstaden ligger.</p>
        <button id="btnConfirm" class="primary" disabled>Bekräfta placering</button>`;
      $("#btnConfirm").addEventListener("click", confirmPin);
    } else {
      panel.innerHTML = `<div class="q">Vilken stad är huvudstad i</div><h2>${esc(p.name)}?</h2>
        <div class="options">${r.options.map((o, k) => `<button data-k="${k}">${esc(o)}</button>`).join("")}</div>`;
      panel.querySelectorAll(".options button").forEach((b) =>
        b.addEventListener("click", () => answerChoice(b.textContent, b)));
    }
  }

  // Klick på kartan = placera/flytta gissning
  map.on("click", (e) => {
    if (!G || G.phase !== "guess" || G.cfg.mode !== "pin") return;
    const ll = [e.lngLat.lng, e.lngLat.lat];
    if (!G.guess) {
      G.guessMarker = addMarker(pinEl("guess"), ll);
    } else {
      G.guessMarker.setLngLat(ll);
    }
    G.guess = ll;
    $("#btnConfirm").disabled = false;
  });

  function reveal(p, html, pts, guessLL) {
    G.phase = "reveal";
    G.score += pts;
    $("#hudScore").textContent = G.score;
    const truth = [p.cLon, p.cLat];
    addMarker(pinEl("truth", p.capital), truth);
    const last = G.i === G.rounds.length - 1;
    $("#panel").innerHTML = `<div class="q">Huvudstad i ${esc(p.name)}</div><h2>${esc(p.capital)}</h2>
      <p class="res">${html}</p>${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}
      <button id="btnNext" class="primary">${last ? "Se resultat" : "Nästa →"}</button>`;
    $("#btnNext").addEventListener("click", advance);
    $("#btnNext").focus();
    if (guessLL) {
      overlay([{ type: "Feature", properties: { kind: "link" }, geometry: { type: "LineString", coordinates: [guessLL, truth] } }]);
      const b = new maplibregl.LngLatBounds(guessLL, guessLL).extend(truth);
      map.fitBounds(b, { padding: PAD, maxZoom: 7, duration: 800 });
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
    reveal(p, `${verdict} Du var <b>${Math.round(d).toLocaleString("sv-SE")} km</b> ifrån · <b>+${pts}</b> poäng`, pts, G.guess);
  }

  function answerChoice(text, btn) {
    if (G.phase !== "guess") return;
    const p = G.rounds[G.i].p;
    const ok = text === p.capital;
    const pts = ok ? MAX_PTS : 0;
    G.results.push({ name: p.name, capital: p.capital, pts, ok, picked: text });
    document.querySelectorAll(".options button").forEach((b) => {
      b.disabled = true;
      if (b.textContent === p.capital) b.classList.add("right");
    });
    if (!ok) btn.classList.add("wrong");
    // visa resultat efter en kort stund så att svarsfärgerna hinner synas
    setTimeout(() => reveal(p, ok ? `<span class="good">Rätt!</span> <b>+${pts}</b> poäng`
      : `<span class="bad">Fel.</span> Du svarade ${esc(text)}.`, pts, null), 650);
  }

  function advance() {
    if (G.phase !== "reveal") return;
    G.i++;
    if (G.i >= G.rounds.length) finish(); else nextRound();
  }

  /* ---------- Slutskärm ---------- */
  function renderBoard(el, ref) {
    el.innerHTML = '<p class="tiny">Hämtar ställning…</p>';
    return Cloud().watchBoard(ref, (rows) => {
      const title = ref.kind === "daily" ? "Dagens topplista" : "Ställning";
      el.innerHTML = `<h3>${title}</h3>` + (rows.length
        ? `<ol class="board">${rows.map((r, i) => `<li class="${r.uid === Cloud().uid ? "me" : ""}">
            <span class="rk">${i + 1}</span><span class="nm">${esc(r.name || "Anonym")}</span>
            <span class="pts">${Number(r.score) || 0}</span></li>`).join("")}</ol>`
        : '<p class="tiny">Inga resultat än.</p>');
    }, () => { el.innerHTML = '<p class="tiny">Kunde inte hämta ställningen.</p>'; });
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
      renderBoard(board, ref);
    } catch (e) {
      console.warn("Online-sparning misslyckades", e);
      board.innerHTML = '<p class="tiny">Kunde inte spara online – en länk med seed används istället.</p>';
    }
    if (shareBtn) shareBtn.disabled = false;
  }

  function showBoardOnly(ref, score) {
    $("#start").hidden = true;
    $("#endCard").innerHTML = `<h1>Du har redan spelat idag</h1>
      <p class="sub">Din poäng i dagens utmaning: <b>${score}</b>. Kom tillbaka imorgon för en ny!</p>
      <div id="board"></div>
      <button id="btnAgain" class="secondary">Tillbaka</button>`;
    $("#end").hidden = false;
    $("#btnAgain").addEventListener("click", () => { location.href = location.pathname; });
    renderBoard($("#board"), ref);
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
    clearMarkers();
    setTarget("");
    $("#panel").hidden = true;
    $("#hud").hidden = true;
    map.easeTo({ center: [10, 25], zoom: 1.4, duration: 800 });

    const max = G.rounds.length * MAX_PTS;
    const pct = G.score / max;
    const rank = pct > 0.9 ? "Geografimästare 🏆" : pct > 0.7 ? "Kartkunnig 🧭" : pct > 0.45 ? "På god väg 🌱" : "Nybörjare – öva mer! 📚";
    const key = "wc.best." + G.cfg.mode;
    const prev = parseInt(store.get(key) || "0", 10);
    const isBest = G.score > prev && G.rounds.length === 10;
    if (isBest) store.set(key, String(G.score));

    let vs = "";
    if (G.cfg.score != null) {
      const who = G.cfg.from || "din kompis";
      vs = G.score > G.cfg.score ? `<div class="vs">🎉 Du vann mot ${esc(who)}! (${G.score} mot ${G.cfg.score})</div>`
        : G.score === G.cfg.score ? `<div class="vs">🤝 Oavgjort mot ${esc(who)} (${G.score} poäng).</div>`
        : `<div class="vs">😅 ${esc(who)} vann med ${G.cfg.score} mot dina ${G.score}. Dags för revansch?</div>`;
    }
    const rows = G.results.map((r) => {
      const detail = G.cfg.mode === "pin" ? `${r.km.toLocaleString("sv-SE")} km` : r.ok ? "✓" : "✗";
      return `<li><span>${esc(r.name)} – ${esc(r.capital)}</span><span>${detail}</span><span class="pts">${r.pts}</span></li>`;
    }).join("");

    $("#endCard").innerHTML = `<h1>${esc(rank)}</h1>
      <div class="score-big">${G.score}<small style="font-size:18px;color:var(--muted)"> / ${max}</small></div>
      ${isBest ? '<p class="res good">Nytt personligt rekord!</p>' : ""}${vs}
      <ul class="list">${rows}</ul>
      <div id="board"></div><p id="boardNote" class="tiny"></p>
      <button id="btnShare" class="primary" ${Cloud().enabled ? "disabled" : ""}>${G.cfg.score != null || (G.cfg.cloud && G.cfg.cloud.kind === "challenge") ? "Skicka revansch" : "Utmana en kompis"}</button>
      <button id="btnAgain" class="secondary">Spela igen</button>`;
    $("#end").hidden = false;
    if (G.cfg.cloud && G.cfg.cloud.kind === "daily") $("#btnShare").hidden = true;
    syncCloud();
    $("#btnAgain").addEventListener("click", () => {
      // starta nytt spel utan utmaningsparametrar
      location.href = location.pathname;
    });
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
    else if (G.phase === "guess" && G.cfg.mode === "pin" && G.guess) confirmPin();
  });

  // Exponera för felsökning/test
  window.__wc = { get G() { return G; }, map, km, pointsFor };
})();
