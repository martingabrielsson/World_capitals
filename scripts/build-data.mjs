// Bygger data/world.js ur Natural Earth (public domain).
// Råfiler (data/raw/) laddas ner från
// https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
//   ne_50m_admin_0_countries.geojson  -> data/raw/countries50.geojson
//   ne_10m_populated_places_simple.geojson -> data/raw/places10.geojson
import fs from "node:fs";

const countries = JSON.parse(fs.readFileSync("data/raw/countries50.geojson", "utf8"));
const places = JSON.parse(fs.readFileSync("data/raw/places10.geojson", "utf8"));

// Länder som tas med (suveräna stater + några ofta omnämnda)
const OK_TYPES = /Sovereign|^Country$|Sovereignty/;
const EXTRA = new Set(["Kosovo", "Israel"]);
const EXCLUDE = new Set(["Jersey", "Guernsey", "Isle of Man", "Aruba", "Curaçao", "Aland", "Greenland",
  "Macao S.A.R", "Hong Kong S.A.R.", "Sint Maarten", "Northern Cyprus", "Somaliland", "Nauru"]);

// Egna val där Natural Earths huvudstad inte är den vi vill ha
const CAPITAL_PICK = { ZAF: "Pretoria", CIV: "Yamoussoukro", BOL: "Sucre" };
const NOTES = {
  ZAF: "Sydafrika har tre huvudstäder: Pretoria (förvaltning), Kapstaden (lagstiftning) och Bloemfontein (rättsväsende).",
  CIV: "Yamoussoukro är officiell huvudstad, men Abidjan är största stad och regeringssäte.",
  BOL: "Sucre är konstitutionell huvudstad. La Paz är regeringssäte.",
};
// Svenska huvudstadsnamn där de skiljer sig från engelska
const SV = {
  Copenhagen: "Köpenhamn", Rome: "Rom", Vienna: "Wien", Prague: "Prag", Warsaw: "Warszawa", Moscow: "Moskva",
  Athens: "Aten", Brussels: "Bryssel", Lisbon: "Lissabon", Belgrade: "Belgrad", Bucharest: "Bukarest",
  Kyiv: "Kiev", Kiev: "Kiev", Cairo: "Kairo", Beijing: "Peking", Tehran: "Teheran", Baghdad: "Bagdad",
  Damascus: "Damaskus", Algiers: "Alger", Khartoum: "Khartum", Luxembourg: "Luxemburg", "Vatican City": "Vatikanstaten",
  Chisinau: "Chișinău", Yerevan: "Jerevan", Tashkent: "Tasjkent", Ashgabat: "Asjchabad", Ulaanbaatar: "Ulan Bator",
  Kathmandu: "Katmandu", Male: "Malé", Havana: "Havanna", Bogota: "Bogotá", Brasilia: "Brasília",
  "Washington, D.C.": "Washington D.C.", "Washington,  D.C.": "Washington D.C.", "Vatican City": "Vatikanstaten", "Kuwait": "Kuwait City", Nicosia: "Nicosia", Riga: "Riga",
  "Sri Jawewardenepura Kotte": "Sri Jayawardenapura Kotte", Naypyidaw: "Naypyidaw", Pristina: "Pristina",
  Mogadishu: "Mogadishu", "Panama City": "Panama City", Bucharest2: "Bukarest", Asuncion: "Asunción",
  "San Jose": "San José", Yaounde: "Yaoundé", Sanaa: "Sanaa", Lome: "Lomé", Dili: "Dili",
  "Sao Tome": "São Tomé", Reykjavik: "Reykjavik", Vaduz: "Vaduz", Bern: "Bern",
  "Port Louis": "Port Louis", "Abu Dhabi": "Abu Dhabi", "N'Djamena": "N'Djamena", Tallinn: "Tallinn",
};
const CONT = { Europe: "Europa", Asia: "Asien", Africa: "Afrika", "North America": "Nordamerika",
  "South America": "Sydamerika", Oceania: "Oceanien" };

const caps = {};
for (const f of places.features) {
  const p = f.properties;
  if (p.adm0cap !== 1) continue;
  (caps[p.adm0_a3] ||= []).push({ name: p.name, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], pop: p.pop_max });
}
// Palestine saknas som adm0cap; South Sudan har ADM0_A3 SDS men ort SSD
const alias = { SDS: "SSD" };
// Manuella huvudstäder där Natural Earth saknar eller har fel ort
const MANUAL = {
  KAZ: { name: "Astana", sv: "Astana", lon: 71.43, lat: 51.13 },
  TZA: { name: "Dodoma", sv: "Dodoma", lon: 35.74, lat: -6.17, note: "Dar es Salaam är största staden, men Dodoma är officiell huvudstad." },
  BEN: { name: "Porto-Novo", sv: "Porto-Novo", lon: 2.63, lat: 6.5, note: "Porto-Novo är officiell huvudstad. Cotonou är största staden och regeringssäte." },
  PLW: { name: "Ngerulmud", sv: "Ngerulmud", lon: 134.62, lat: 7.5 },
  AND: { name: "Andorra la Vella", sv: "Andorra la Vella", lon: 1.52, lat: 42.51 },
  SSD: { name: "Juba", sv: "Juba", lon: 31.58, lat: 4.85 },
  LKA: { name: "Sri Jayawardenepura Kotte", sv: "Sri Jayawardenepura Kotte", lon: 79.92, lat: 6.89, note: "Colombo är största staden och regeringssäte." },
};
const CONT_FIX = { MUS: "Afrika", SYC: "Afrika", MDV: "Asien", COM: "Afrika", CPV: "Afrika" };

const q = (n) => Math.round(n * 100) / 100;
const quant = (c) => (typeof c[0] === "number" ? [q(c[0]), q(c[1])] : c.map(quant));

const out = [], skipped = [];
for (const f of countries.features) {
  const p = f.properties;
  const name = p.NAME;
  const okType = OK_TYPES.test(p.TYPE) || EXTRA.has(name);
  if (!okType || EXCLUDE.has(name)) continue;
  const code = alias[p.ADM0_A3] || p.ADM0_A3;
  // befolkning (stadens största uppgift) för manuellt valda huvudstäder: sök på namn, annars landets angivna huvudstad
  const popOf = (name) => {
    const hit = places.features.find((x) => x.properties.name === name && x.properties.adm0_a3 === code);
    return hit ? hit.properties.pop_max : ((caps[code] || [{}])[0].pop || 0);
  };
  const list = MANUAL[code] ? [{ name: MANUAL[code].name, lon: MANUAL[code].lon, lat: MANUAL[code].lat, pop: popOf(MANUAL[code].name) }] : caps[code];
  if (!list) { skipped.push(name); continue; }
  const pick = MANUAL[code] ? list[0] : CAPITAL_PICK[code] ? list.find((c) => c.name === CAPITAL_PICK[code]) || null : list[0];
  let cap = pick;
  if (!cap && CAPITAL_PICK[code]) {
    // Sucre ligger inte som adm0cap i datan -> hämta ur alla orter
    const hit = places.features.find((x) => x.properties.name === CAPITAL_PICK[code] && x.properties.adm0_a3 === code);
    if (hit) cap = { name: hit.properties.name, lon: hit.geometry.coordinates[0], lat: hit.geometry.coordinates[1], pop: hit.properties.pop_max };
  }
  if (!cap) { skipped.push(name + " (capital pick)"); continue; }
  out.push({
    type: "Feature",
    properties: {
      id: p.ISO_A3 && p.ISO_A3 !== "-99" ? p.ISO_A3 : code,
      name: name === "eSwatini" || p.NAME_SV === "Swaziland" ? "Eswatini" : (p.NAME_SV || name),
      nameEn: name,
      capital: (MANUAL[code] && MANUAL[code].sv) || SV[cap.name] || cap.name,
      capitalEn: cap.name,
      cLon: q(cap.lon), cLat: q(cap.lat),
      pop: Math.round(cap.pop || 0), // invånare i huvudstaden (Natural Earth pop_max), används för att välja stora städer i duell
      continent: CONT_FIX[code] || CONT[p.CONTINENT] || p.CONTINENT,
      note: NOTES[code] || (MANUAL[code] && MANUAL[code].note) || null,
    },
    geometry: { type: f.geometry.type, coordinates: quant(f.geometry.coordinates) },
  });
}
out.sort((a, b) => a.properties.name.localeCompare(b.properties.name, "sv"));
fs.writeFileSync("data/world.js", "window.WORLD_DATA=" + JSON.stringify({ type: "FeatureCollection", features: out }) + ";");
console.log("länder:", out.length, "storlek:", (fs.statSync("data/world.js").size / 1e6).toFixed(2), "MB");
console.log("hoppade över:", skipped.join(", "));
const byC = {}; out.forEach((f) => (byC[f.properties.continent] = (byC[f.properties.continent] || 0) + 1));
console.log(byC);
console.log(out.map((f) => f.properties.name + " – " + f.properties.capital).join("\n"));
