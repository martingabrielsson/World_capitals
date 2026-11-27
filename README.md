# 🌍 Världens huvudstäder

Webbspel för att lära sig världens huvudstäder – ensam eller mot en kompis.
Helt gratis stack: MapLibre GL + Natural Earth (inga kartleverantörer, inga API-nycklar).

## Spellägen
- **📍 Placera på kartan** – klicka där huvudstaden ligger. Poäng efter avstånd (max 1000/fråga).
- **🔤 Välj huvudstad** – flerval med fyra alternativ.

## Utmana en kompis
Efter ett spel skapas en länk med `seed` (samma frågor), område, läge, ditt namn och din poäng.
Kompisen spelar samma frågor och får se vem som vann. Ingen server behövs.

## Köra lokalt
```powershell
node scripts/dev-server.mjs 5173   # öppna http://localhost:5173
```
(Spelet fungerar även som statiska filer på GitHub Pages.)

## Data
`data/world.js` genereras av `scripts/build-data.mjs` från Natural Earth (public domain):
`ne_50m_admin_0_countries` och `ne_10m_populated_places_simple`. Ladda ner råfilerna till `data/raw/`
(se kommentaren överst i skriptet) och kör `node scripts/build-data.mjs`.
195 länder. Specialfall (Sydafrika, Bolivia, Elfenbenskusten, Tanzania m.fl.) har egna anteckningar.

## Roadmap
1. ✅ MVP: kartläge, flervalsläge, seed-utmaningar
2. Firebase (Auth anonym, Firestore): sparade utmaningar och resultat, topplista
3. Realtidsduell, daglig utmaning, repetition av missade länder

Kartdata: Natural Earth. Kartbibliotek: MapLibre GL JS (BSD-3).
