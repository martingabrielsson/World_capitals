// Bygger data för de extra spellägena: amerikanska stater, svenska landskap och svenska städer.
// Råfiler (data/raw/, laddas ner manuellt, ingår inte i git):
//   admin1_50m.geojson              <- Natural Earth ne_50m_admin_1_states_provinces (public domain)
//   svenska-landskap-klippt.geo.json <- https://github.com/perliedman/svenska-landskap (Lantmäteriet, CC0)
// Kör: node scripts/build-regions.mjs
import fs from "node:fs";

// ---- förenkling (Douglas-Peucker) ----
function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyRing(ring, tol, dec) {
  // slutna ringar delas vid punkten längst från start så att algoritmen fungerar
  let m = 0, md = -1;
  ring.forEach((p, i) => { const d = Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]); if (d > md) { md = d; m = i; } });
  const s = [...dp(ring.slice(0, m + 1), tol), ...dp(ring.slice(m), tol).slice(1)];
  const r = (n) => Math.round(n * 10 ** dec) / 10 ** dec;
  return s.map((p) => [r(p[0]), r(p[1])]);
}
const polysOf = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
const bboxOf = (ring) => {
  let w = 1e9, s = 1e9, e = -1e9, n = -1e9;
  for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w, s, e, n];
};

// Gör en förenklad FeatureCollection (bara yttre ringar) med id, namn, mittpunkt och bbox för största delen
function build(features, { tol, dec, minArea }) {
  const out = [];
  for (const f of features) {
    const polys = [];
    let best = null, bestArea = -1;
    for (const poly of polysOf(f.geometry)) {
      const ring = poly[0];
      const bb = bboxOf(ring), area = (bb[2] - bb[0]) * (bb[3] - bb[1]);
      if (area < minArea && polys.length) continue; // släpp småöar (behåll alltid minst en del)
      const s = simplifyRing(ring, tol, dec);
      if (s.length < 4) continue;
      polys.push([s]);
      if (area > bestArea) { bestArea = area; best = bb; }
    }
    if (!polys.length) throw new Error("tom geometri: " + f.properties.name);
    out.push({
      type: "Feature",
      properties: { ...f.properties, cLon: +((best[0] + best[2]) / 2).toFixed(3), cLat: +((best[1] + best[3]) / 2).toFixed(3), bbox: best.map((v) => +v.toFixed(3)) },
      geometry: { type: "MultiPolygon", coordinates: polys },
    });
  }
  return { type: "FeatureCollection", features: out };
}
const write = (file, name, fc) => {
  fs.writeFileSync(file, `window.${name}=` + JSON.stringify(fc) + ";");
  console.log(file, (fs.statSync(file).size / 1024).toFixed(0), "kB,", fc.features.length, "objekt");
};

// ---- Amerikanska stater (50 stater, utan District of Columbia) ----
const admin1 = JSON.parse(fs.readFileSync("data/raw/admin1_50m.geojson", "utf8"));
const states = admin1.features
  .filter((f) => f.properties.iso_a2 === "US" && f.properties.postal !== "DC")
  .map((f) => ({ ...f, properties: { id: f.properties.postal, name: f.properties.name_sv || f.properties.name, nameEn: f.properties.name } }));
write("data/usa.js", "USA_REGIONS", build(states, { tol: 0.04, dec: 2, minArea: 0.4 }));

// ---- Svenska landskap (25) ----
const ls = JSON.parse(fs.readFileSync("data/raw/svenska-landskap-klippt.geo.json", "utf8"));
const landskap = ls.features.map((f) => ({ ...f, properties: { id: String(f.properties.landskapskod), name: f.properties.landskap, landsdel: f.properties.landsdel } }));
write("data/landskap.js", "LANDSKAP_REGIONS", build(landskap, { tol: 0.005, dec: 3, minArea: 0.0008 }));

// ---- Svenska städer: de 15 största tätorterna (SCB, ungefärlig befolkning 2020) ----
const cities = [
  ["Stockholm", 18.0686, 59.3293, 1600000], ["Göteborg", 11.9746, 57.7089, 600000], ["Malmö", 13.0038, 55.605, 350000],
  ["Uppsala", 17.6389, 59.8586, 177000], ["Västerås", 16.5448, 59.6099, 127000], ["Örebro", 15.2134, 59.2753, 126000],
  ["Linköping", 15.6214, 58.4108, 115000], ["Helsingborg", 12.6945, 56.0465, 113000], ["Jönköping", 14.1618, 57.7826, 112000],
  ["Norrköping", 16.1924, 58.5877, 96000], ["Lund", 13.191, 55.7047, 94000], ["Umeå", 20.263, 63.8258, 90000],
  ["Gävle", 17.1413, 60.6749, 76000], ["Borås", 12.9401, 57.721, 73000], ["Södertälje", 17.6253, 59.1955, 73000],
].map(([name, lon, lat, pop]) => ({ id: name, name, lon, lat, pop }));
fs.writeFileSync("data/se_cities.js", "window.SE_CITIES=" + JSON.stringify(cities) + ";");
console.log("data/se_cities.js", cities.length, "städer");
