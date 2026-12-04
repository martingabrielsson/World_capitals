# 🌍 Världens huvudstäder

Webbspel för att lära sig världens huvudstäder – ensam eller mot en kompis.
Helt gratis stack: MapLibre GL + Natural Earth (inga kartleverantörer, inga API-nycklar).

## Spellägen
- **📍 Placera på kartan** – klicka där huvudstaden ligger. Poäng efter avstånd (max 1000/fråga).
- **🔤 Välj huvudstad** – flerval med fyra alternativ.
- **🏛️ Välj huvudstad Europa** – samma flerval, men bara europeiska huvudstäder (området är låst till Europa). Egna rekord och **online-topplista** (veckan/alltid, bara spel med 10 frågor; kräver Firebase och uppdaterade regler). Kan även spelas som duell via Skapa rum.
- **🌍 Gissa landet** – huvudstaden visas, klicka på rätt land på kartan. Rätt = 1000 poäng. Små länder (t.ex. Malta)
  godkänns om du klickar inom 150 km från huvudstaden. Frågor där huvudstaden heter som landet (Monaco, Singapore …) utelämnas.
- **🗽 Amerikanska stater** – en slumpad stat visas, markera den på kartan (50 stater, utan District of Columbia).
  Vyn visar de 48 sammanhängande staterna; Alaska och Hawaii får en vidare vy. Rätt stat = 1000 poäng.
- **🌲 Svenska landskap** – samma spel för Sveriges 25 landskap.
- **🏙️ Svenska städer** – placera Sveriges 15 största städer (tätorter) på kartan; landskapsgränserna visas som orientering.
  Poäng efter avstånd (ca 80 km halvering). Städerna: Stockholm, Göteborg, Malmö, Uppsala, Västerås, Örebro, Linköping,
  Helsingborg, Jönköping, Norrköping, Lund, Umeå, Gävle, Borås och Södertälje.
  De tre lägena har egna rekord och syns i profilens historik. De kan spelas som **duell** (runda för runda, 30 s per fråga),
  men inte som sparad utmaning eller i repetitionen ännu.
  Kartdata laddas först när läget väljs (`data/usa.js`, `data/landskap.js`, `data/se_cities.js`) och genereras av
  `node scripts/build-regions.mjs` från Natural Earth (stater) och perliedman/svenska-landskap (CC0, Lantmäteriet).
- **❤️ Överlevnad** – kartfrågor med tre liv. Över ca 300 km från rätt plats (under 550 poäng) kostar ett liv. Alla länder i
  området i slumpad ordning, spelet slutar när liven är slut. Rekord = antal klarade länder (sparas lokalt).
- **⏱️ Tidsrace** – 60 sekunder, flervalsfrågor, 100 poäng per rätt svar, fel svar drar 3 sekunder. Rekord sparas lokalt.
  Överlevnad och tidsrace kan även spelas som duell mot en kompis (se nedan), men inte som sparad utmaning.
  **Online-topplista** (kräver Firebase): en bästa poäng per spelare, per läge och område (`boards/{läge}-{område}/entries/{uid}`).
  **Placera huvudstaden, Välj huvudstaden och Gissa landet** har också poängtopplistor, per område (`boards/{pin|choice|country}-{område}`), veckan/alltid, bara för egna spel med 10 frågor (inte kompisutmaningar eller dagens). Dueller visar listan men skickar inte in.
  Även **amerikanska stater, svenska landskap och svenska städer** har poängtopplistor (veckan/alltid, bara spel med 10 frågor; `boards/{usa|landskap|stader}-world`).
  Visas efter spelet och via **🏆 Visa topplista** på startskärmen. Poängen räknas i klienten, så fusk är möjligt (reglerna begränsar bara max).
  Land-läget fungerar även i utmaningar, duell och repetition (kräver uppdaterade `firestore.rules` för sparade utmaningar/rum i detta läge).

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

## Firebase (valfritt, gratis Spark-plan)
Utan konfiguration fungerar spelet som vanligt (utmaning via seed-länk). Med Firebase får du:
sparade utmaningar (`?c=ID`) med live-ställning och **Dagens utmaning** med topplista. Dagens utmaning är 10 flervalsfrågor (Välj huvudstad) med enbart europeiska huvudstäder, samma frågor för alla.

1. Skapa ett projekt på https://console.firebase.google.com (Analytics behövs inte).
2. **Build → Authentication → Sign-in method**: aktivera **Anonymous**.
3. **Build → Firestore Database**: skapa databas (production mode). Fliken **Rules**: klistra in innehållet i `firestore.rules` och publicera.
4. **Authentication → Settings → Authorized domains**: lägg till `martingabrielsson.github.io` (localhost finns redan).
5. **Projektinställningar → Dina appar → Webbapp (</>)**: kopiera `firebaseConfig` och klistra in i `js/firebase-config.js`.
   Webbkonfigurationen är inte hemlig; skyddet ligger i reglerna.
6. Undvik Cloud Functions (kräver betalplan). Allt körs i klienten + Security Rules.

Datamodell: `challenges/{id}` (seed, område, läge, antal) med `results/{uid}`, samt `daily/{YYYY-MM-DD}/results/{uid}`.
Resultat kan bara skapas (aldrig ändras), en per spelare. Poängen valideras mot max, men eftersom poängen
räknas i klienten kan en motiverad spelare fuska. Det är en avvägning för en kompisapp.

## Meny längst ned
Startskärmen har en genomskinlig, rundad och flytande bar längst ned (`#tabbar`, layout efter appen Yrvaken: max 380 px, lika stora
flikar med ikon över text, inbyggda SVG-ikoner) med upp till fem flikar: **Min profil**, **Dagens** (dagens utmaning), **Topplista**, **Skapa rum** och
**Joina rum**. Dagens, Skapa rum och Joina rum kräver Firebase och visas bara då (och inte när appen öppnats via en utmaningslänk).
**Skapa rum** öppnar ett fönster där du väljer spel (alla åtta lägen), område och antal frågor (förifyllt från startskärmen). **Joina rum** öppnar ett litet fönster där du skriver namn och
rumskod; en inbjudningslänk (`?room=KOD`) öppnar det med koden ifylld. Baren syns bara på startskärmen, inte under spel.
**Topplista** (dagens topplista med val Alla | Kompisar) syns alltid, även innan du spelat, och **Dagens** döljs när du redan spelat dagens utmaning (märket `wc.dailyDone` sätts lokalt när du spelat klart, och vid start kontrolleras
molnet så att det även gäller på en ny enhet när du är inloggad). I alla spel finns en **←**-knapp längst upp till höger i toppraden som tar dig tillbaka till huvudmenyn (med bekräftelse:
svaren i spelet sparas inte, och i en duell blir kompisen kvar i rummet). Slutskärmen har en **Huvudmeny**-knapp, och skärmen
"Du har redan spelat idag" likaså.

## Layout på telefon (iPhone)
Skärmformatet följer samma modell som Fickkompassen (som fungerar bra på iPhone):
- **Sidan (dokumentet) scrollar**, medan kartan och menyraden ligger fasta. Skärmarna (start, profil, slutskärm m.fl.) ligger i flödet med
  `min-height: 100dvh`; bara fönstren Skapa/Joina rum ligger fast ovanpå. När en skärm visas hoppar sidan till toppen.
- **Menyraden** ligger `position: fixed` med `bottom: env(safe-area-inset-bottom) + 16px` och `left: 50%; translateX(-50%)`.
- **Ingen `viewport-fit=cover`** i viewport-taggen och statusraden är `black` (ogenomskinlig), så innehållet stannar inom iPhones säkra område
  och hamnar inte under statusraden.
- Toppraden i spelet ligger `env(safe-area-inset-top) + 14px` från toppen.

## Spelarprofil
Knappen **👤 Min profil** på startskärmen samlar: visningsnamn (anges en gång och används överallt), rekord per läge,
repetitionsstatistik och de senaste 50 spelen (med resultat i dueller). Allt ligger lokalt i webbläsaren; med Google-inloggning
synkas hela profilen via Firestore (`users/{uid}`: stats, bests, history, name). Vid synk slås lokala och molndata ihop
(högsta rekord, union av historik, senast ändrade namn, nyaste post per land i repetitionen).
**Integritet:** profilsidan förklarar vad som sparas, och **Radera mitt konto och mina data** tar bort profilen,
topplisteposter, resultat i utmaningar/dagens utmaning, inloggningskontot och lokala data. Resultat i avslutade duellrum kan ligga kvar.
Googles e-postadress sparas inte i spelets databas. Kräver uppdaterade `firestore.rules`.

## Kompisar och utmaningshistorik
- **Kompisar** (kräver Google-inloggning): på **Min profil** finns **🤝 Bjud in en kompis**, som delar en länk (`?friend=UID`).
  Kompisen öppnar länken, loggar in och trycker **Lägg till** – då blir ni kompisar direkt åt båda hållen
  (`friendLinks/{uid1_uid2}`, utan server). Ett publikt visningsnamn (`publicProfiles/{uid}`) visar vem som bjuder in.
  Kompisar kan tas bort från profilen.
- **Topplistor** (överlevnad, tidsrace, dagens utmaning) har val **Alla | Kompisar** för inloggade.
- **Utmaningar och dueller** på profilen: ställning för sparade utmaningar (live), **Dela** utmaningslänken igen,
  och **Revansch** i duell (skapar ett nytt rum med samma läge och område).
- Raderar du kontot tas även ditt publika namn och dina kompisskap bort.
- Begränsning: den som känner ditt uid kan lägga till dig som kompis (du kan ta bort dem). Kräver uppdaterade `firestore.rules`.

## Startbild och välkomstskärm
- **Startbild:** när appen startas hoppar en gul prick med en svans mellan stora huvudstäder (Tokyo → Peking → New Delhi → Moskva)
  på den riktiga kartan, med stadens namn vid varje landning. Den tar ca 6 sekunder och kan hoppas över med ett tryck.
  Vyn anpassas efter städerna (MapLibre kan inte visa hela världen på en smal telefon). Städerna och antalet hopp ställs in
  överst i startbildens kod (`SPLASH_CITIES`, `SPLASH_HOPS`). Respekterar "minska rörelse" (stillbild).
- **Välkomstskärm:** visas efter startbilden för den som inte är inloggad och inte tidigare valt: **Fortsätt med Google**
  eller **Spela anonymt**. Valet sparas (`wc.welcomed`), så skärmen visas inte igen. Inloggade går direkt till startskärmen,
  och utan Firebase-konfiguration visas den inte alls.
- Startbild och välkomstskärm hoppas över när appen öppnas via en länk (utmaning, duellrum eller kompisinbjudan).

## Installera som app (PWA) och delning
- `manifest.webmanifest`, `sw.js` och ikoner gör att spelet kan läggas på hemskärmen och startas offline
  (Chrome/Android: **📲 Installera appen** på startskärmen. iPhone: Dela → Lägg till på hemskärmen).
  Service workern använder "nätverk först" så man alltid får senaste versionen när man är online.
  Byter du filer som ska finnas offline: uppdatera listan `SHELL` och `CACHE` i `sw.js`.
- Länkar får förhandsvisning (Open Graph) med `og.png`. Ikoner och bild genereras av `node scripts/make-icons.mjs`.
- Layouten är anpassad för mobil (säkra områden, touchvänliga knappar, topplist som radbryter).

## Veckovisa topplistor
Överlevnad och tidsrace skickar in till både en allt-tid-lista och en veckolista (`boards/{läge}-{område}-w{ÅÅÅÅVV}`, ISO-vecka i UTC).
Veckolistor nollställs automatiskt eftersom varje vecka får ett eget id. På topplistorna väljer du **Veckan | Alltid** (och Alla | Kompisar).
Veckolistorna du skickat in till sparas i profilen så att de kan raderas när du raderar ditt konto.

## Repetition av missade länder
Alla svar registreras lokalt i webbläsaren (`localStorage`). Länder du missar (kartläge: över ca 300 km från
rätt plats, flerval: fel svar, duell: tiden gick ut) hamnar i en repetitionskö enligt Leitner-systemet:
fel svar → direkt igen, rätt svar → tillbaka efter 1, 3, 7, 14 och 30 dagar. Knappen **🔁 Repetera missade länder**
på startskärmen spelar de länder som är dags att repetera (mest försenade först).

**Inloggning med e-post + lösenord** (ruta med Google, e-post, Skapa konto, Logga in och Glömt lösenord; kräver att Email/Password är aktiverat i Firebase Console, minst 6 tecken, ingen e-postverifiering).
**Synk mellan enheter:** inloggning med Google eller e-post (på **Min profil**) (kopplas till det anonyma kontot, så
tidigare resultat behålls). Statistiken sparas då i `users/{uid}` i Firestore och slås ihop med lokala data
(per land vinner den senast uppdaterade posten). Kräver att Google-inloggning är aktiverad i Firebase Console
(Authentication → Sign-in method → Google) och att reglerna i `firestore.rules` är publicerade.
Utloggning lämnar lokal statistik kvar på enheten.

## Realtidsduell
Skapa ett rum (**Skapa rum**), skicka rumskoden eller länken (`?room=KOD`) till kompisar. **Upp till 5 spelare** per rum.
Lobbyn visar vilka som anslutit; **värden startar spelet** när alla som ska vara med är där (minst 2). Därefter kan ingen fler gå med.
Alla spelar samma frågor samtidigt. Varje fråga har 30 sekunders gräns. När alla har svarat visas facit
med allas placeringar och poäng. Svarar någon inte kan man efter 45 s fortsätta utan den spelaren. Slutskärmen visar placering och ställning.
Datamodell: `rooms/{kod}` (fält `players`: uid → namn, `status`: waiting/playing) med `answers/{uid}_{runda}`.
**Urval i duell:** de största huvudstäderna väljs i första hand (chansen följer invånarantalet, `pop` i kartdatan), och när
hela världen är vald är 70 % av frågorna från Europa (resten fördelas på övriga världsdelar). Vid ett valt område
(t.ex. Asien) gäller bara storleksvikten. Samma seed ger samma frågor hos båda spelarna. Justera `DUEL_EUROPE_SHARE` och
`DUEL_SIZE_BIAS` i `js/game.js`.

**Duell i alla lägen:** karta, flerval och gissa landet spelas runda för runda (båda svarar, facit visas). **Överlevnad** och **tidsrace** spelas parallellt: samma frågor, var och en i egen takt, och resultaten jämförs när båda är klara (`rooms/{kod}/finals/{uid}`).
**Kräver att du publicerar uppdaterade `firestore.rules`** (Firestore → Rules → Publish).

## Roadmap
1. ✅ MVP: kartläge, flervalsläge, seed-utmaningar
2. ✅ Firebase: anonym inloggning, sparade utmaningar, live-ställning, dagens utmaning
3. ✅ Realtidsduell (rum med kod, 30 s per fråga)
4. ✅ Repetition av missade länder (Leitner, lokalt)
5. ✅ Synk av statistik mellan enheter (Google-inloggning + Firestore)
6. Fler spellägen

Kartdata: Natural Earth. Kartbibliotek: MapLibre GL JS (BSD-3).
