# Zadání: mobilní aplikace pro nabíjení Leapmotor C10 800V

## 1. Cíl

Postavit **mobilní webovou aplikaci (PWA)** v češtině, kterou si uživatel přidá na plochu telefonu. Aplikace:

1. ukáže na skutečné mapě nabíjecí stanice v ČR, **které jeho auto opravdu nabijí**,
2. u každé stanice ukáže **nejlevnější cenu za kWh** podle aplikací, které uživatel má (bez měsíčních paušálů),
3. **naplánuje trasu** (z aktuální polohy GPS nebo zadaného místa) a navrhne nabíjecí zastávky podle stavu baterie, spotřeby a ceny,
4. předá trasu do navigace (Google Mapy, Mapy.cz).

Uživatel z 95 % nabíjí doma. Veřejné nabíjení řeší na cestách a chce platit co nejméně, **žádný paušál**.

Současný prototyp (`prototyp/index.html`) funguje, ale běží v zabezpečeném rámu Claude, takže nemá GPS, skutečné trasy ani podrobnou mapu. To má nová verze vyřešit.

## 2. Auto – pevné parametry

| Parametr | Hodnota |
|---|---|
| Model | Leapmotor C10, verze 800 V, RWD, baterie LFP 81,9 kWh (netto) |
| DC nabíjení | CCS2, max. 180 kW; reálně ~190 kW špička, ~167 kW průměr 19→~80 % (test fDrive.cz) |
| **Klíčové omezení** | **Nemá booster. Stojan musí dodat výstupní napětí nad 750 V** (štítek u nabíjecího portu). Stojan max. 500 V nabíjení vůbec nespustí. |
| AC nabíjení | Typ 2, max. 11 kW |
| CHAdeMO | nepodporuje – stojany jen s CHAdeMO ignorovat |

## 3. Spotřeba (nastavení uživatele)

- **Listopad–únor: 20 kWh/100 km**, ostatní měsíce **16 kWh/100 km** – podle data plánované cesty (ne podle dneška).
- **Dálniční úseky: +30 %** (jen na dálničních úsecích trasy, ne na celé trase). Typ úseku vezmi z routovací služby (např. `waytype`/`road class` motorway/trunk).
- Výchozí: nabíjet na 80 %, rezerva v cíli 10 %, min. příjezd na stanici 7 %. Vše nastavitelné.
- Nabíjecí čas: výkon = min(výkon stojanu × 0,9; 150 kW); nad 80 % SoC počítat s 40 % tohoto výkonu.

## 4. Kompatibilita stanic (nejdůležitější logika)

Registr MPO neuvádí výrobce stojanu, proto se kompatibilita **odhaduje** a uživatelovy zkušenosti mají přednost. Stavy: `ověřeno`, `pravděpodobně ano`, `ověřit`, `spíš ne`, `nefunguje`, plus `AC` (vždy funguje, jen pomalu).

**Ověřené zkušenosti uživatele (mají nejvyšší prioritu):**
- E.ON 75 kW – **nabíjí** (Alpitronic, do 1000 V)
- Shell, MOL, Orlen rychlonabíječky – **nabíjí**
- **Lidl DC – nenabil** (vyřadit z plánování)
- PRE hub Novovysočanská, Praha 9 (Alpitronic 400 kW) – ověřeno testem fDrive.cz s C10 800V

**Pravidla v tomto pořadí (první shoda vyhrává):**
1. Uživatel stanici označil „Nabilo / Nenabilo“ → jeho výsledek.
2. Bez DC CCS → `AC`.
3. Tesla → `spíš ne` (V3 max. ~500 V; jen skříně V4 umí 1000 V).
4. Ionity → `pravděpodobně ano` (jen stojany do 920–1000 V).
5. Lidl → `nefunguje`.
6. Shell / MOL / Orlen nad 50 kW → `ověřeno`.
7. E.ON 70–80 kW → `ověřeno`; E.ON 51–149 kW → `pravděpodobně ano`.
8. Jakákoli stanice ≥150 kW → `pravděpodobně ano` (ČEZ ultrarychlé = mj. Ekoenergetyka Axon 150–1000 V).
9. „E.ON Česká republika s.r.o.“ ≤50 kW → `spíš ne` (starší ABB 500 V).
10. „E.ON Drive Infrastructure CZ“ 31–50 kW → `ověřit` (DC wallbox Alpitronic do 1000 V, ale nejisté).
11. DC ≤30 kW → `spíš ne`.
12. ČEZ ≤50 kW → `spíš ne` (typicky ABB Terra 53/54 na 500 V; ČEZ má takových ~550).
13. PRE 51–149 kW → `pravděpodobně ano` (Alpitronic).
14. Ostatní ≤50 kW → `spíš ne`; zbytek → `ověřit`.

**Plánovač používá jen `ověřeno` a `pravděpodobně ano`** (a stanice označené uživatelem jako Nabilo).

**Rozpoznání hardwaru podle štítku** (nástroj „Nabije mě tenhle stojan?“):

| Hardware | Výsledek |
|---|---|
| Alpitronic HYC50/150/200/300/400 (do 1000 V) | nabije |
| Ionity – jakýkoli | nabije |
| ABB Terra 54 **HV** (150–920 V) | nabije, max. 50 kW |
| ABB Terra 94/124/184, Terra HP, Terra 360 (do 920 V) | nabije |
| Ekoenergetyka Axon (150–1000 V), Kempower (do 1000 V) | nabije |
| Siemens CPC 50/150 (do 920 V, nad 850 V derating) | nabije, pomaleji |
| ABB Terra 53, ABB Terra 54 bez HV (500 V) | nenabije |
| Tesla Supercharger V2/V3 | nenabije |
| Circontrol Raption 50, Efacec QC45, Tritium RT50 | pravděpodobně nenabije |

## 5. Ceny (Kč/kWh s DPH, bez paušálu)

Uživatel **má aplikace E.ON Drive a PRE**. Volitelně (zaškrtávací) **ČEZ futurego Basic** a **MOL Plugee** (registrace zdarma). Platba **kartou bez aplikace** se počítá vždy. Volba „Odebírám elektřinu/plyn od PRE“ (tarif Silver zdarma).

Pro každou stanici: vezmi všechny cesty platby, které uživatel má, a ukaž **nejlevnější** + ostatní pro srovnání. Třídy: AC / DC do 149 kW / UFC od 150 kW.

| Aplikace → síť | AC | DC | UFC |
|---|---|---|---|
| **E.ON Drive → E.ON** den 8–20 h | 9,50 (≤100 kW) | 9,50 (≤100 kW) / 13,00 (101–200) | 16,90 (201–400) |
| **E.ON Drive → E.ON** noc 20–8 h | 8,00 | 8,00 / 10,00 | 12,00 |
| E.ON Drive → ČEZ | 13 | 17 | 23 |
| E.ON Drive → PRE | 12 | 17 | 18,50 |
| E.ON Drive → Shell / Ionity / Teplárny Brno / innogy / MOL | – / 23 / 14 / 9,50 / 16 | 17 / 23 / 19 / 13,50 / 21,50 | 17 / 23 / 22 / 13,50 / 21,60 |
| **PRE Start → PRE** (Silver pro zákazníky PRE) | 9 (8) | 12 (11) | 14 (13) |
| PRE → E.ON / ČEZ / Shell / innogy / Ionity / Orlen | 13 / 12 / 17 / 11 / 25 / 13 | 18 / 19 / 17 / 18 / 25 / 13 | 21 / 26 / 17 / 18 / 25 / 13 |
| **ČEZ Basic → ČEZ** | 9,90 | 12,90 | 15,90 |
| ČEZ Basic → E.ON / PRE / Ionity / Shell / Orlen / innogy | 13,70 / 12,70 / 22,70 / 16,70 / 16,70 / 12,70 | 18,70 / 18,70 / 22,70 / 16,70 / 16,70 / 19,70 | 22,70 / 19,70 / 22,70 / 16,70 / 16,70 / 19,70 |
| **MOL Plugee (registrovaný)** | 8,30 | 13 | 14 |
| **Kartou bez aplikace:** Orlen | – | 11 | 11 |
| Shell | – | 15 | 15 |
| ČEZ | 11,90 | 16,90 | 22,90 |
| E.ON (den / noc) | 10,50 / 8,50 | 10,50 / 8,50 (≤100), 14,50 / 11 (101–200) | 19,90 / 14 |
| Ionity / MOL / Teplárny Brno | – | 21 / 14,50 / 17,80 | 21 / 15,50 / 17,80 |

Zdroje (ověřit aktuálnost, ceníky se mění několikrát ročně):
- E.ON Drive ceník od 1. 4. 2026 (vč. roamingu), ccs.cz / eon-drive.cz
- PRE Charge Start: pre.cz; PRE ceník ostatních provozovatelů od 1. 7. 2026: premobilita.cz
- ČEZ futurego ceník od 1. 10. 2026: cez.cz
- Orlen, Shell, MOL: wattbox.cz (11/2026); přehled autohled.cz (10/2026)

Provozovatel → síť podle názvu v registru: `E.ON*` → eon, `IONITY` → ionity, `Pražská energetika` → pre, `ORLEN` → orlen, `ČEZ`/`Kaufland`/`Benzina` → cez, `Shell` → shell, `MOL` → mol, `Lidl` → lidl, `Teplárny Brno` → tb, `innogy` → innogy, `Tesla` → tesla.

## 6. Data stanic

- Zdroj: **registr veřejně přístupných dobíjecích stanic MPO** (XLSX, aktualizace zhruba měsíčně). Aktuální soubor: `data/Seznam_verDS_2026_08_31_v00.xlsx` (stav k 31. 8. 2026; 3 735 stanic, z toho 2 022 s DC CCS).
- URL vzor: `https://mpo.gov.cz/assets/cz/energetika/statistika/statistika-a-evidence-cerpacich-a-dobijecich-stanic/RRRR/M/Seznam_verDS_RRRR_MM_DD_v00.xlsx`
- Převod: `python3 scripts/mpo_to_json.py <xlsx> data/stations.json` (formát popsán v hlavičce skriptu).
- Struktura XLSX: hlavička na řádku 7 (index 6); sloupce B ulice, E obec, F provozní doba, G LAT, H LON, J provozovatel; konektory 1–3 vždy po 5 sloupcích od M: typ (AC/DC/UFC), výkon kW, standard (Typ 2/CCS2/CHAdeMO), **způsob připojení (kabel/zásuvka)**, vyloučený souběh. Sekce „2. … těžká užitková vozidla“ přeskočit.
- **Vlastní kabel:** AC konektor se „zásuvkou“ = uživatel potřebuje vlastní kabel Typ 2 (Mennekes). Zobrazit výrazně („🔌 vlastní kabel“). DC má kabel vždy.
- Ideálně: GitHub Action jednou měsíčně stáhne nejnovější XLSX a přegeneruje JSON (pokud se nepodaří najít URL, stačí ruční nahrání souboru v aplikaci).

## 7. Funkce

**Mapa (hlavní obrazovka)**
- Leaflet + dlaždice OpenStreetMap, clustering bodů, barva = stav kompatibility, poloha uživatele (GPS) s tlačítkem „Moje poloha“.
- Filtry: „Nabije mě“ (výchozí) / „Všechny DC“ / „AC pomalé (vlastní kabel)“; výkon: vše / levné do 100 kW / 150 kW+.
- Detail stanice: provozovatel, adresa, DC a AC výkon, kabel/zásuvka, provozní doba, stav + důvod, nejlevnější cena a přes co, ostatní ceny, cena za nabití (z % na %), tlačítka Navigovat (Google Mapy, Mapy.cz), **Nabilo ✓ / Nenabilo** (uloží se a přebije odhad).
- Seznam „nejlevnější v okolí“ seřazený podle ceny nebo vzdálenosti od GPS.

**Plánovač trasy**
- Odkud: GPS (výchozí) nebo hledání místa (geokódování, např. Nominatim / ORS geocode / Mapy.cz API). Kam: hledání místa. Datum cesty (určuje zimu/léto).
- Stav baterie na startu: **ruční zadání posuvníkem** (pamatovat poslední). Integraci s aplikací Leapmotor **nedělat** – oficiální API neexistuje, neoficiální přístup může Leapmotor zablokovat účet.
- Skutečná trasa ze služby **OpenRouteService** (bezplatný klíč) nebo OSRM; spotřeba po úsecích (dálnice +30 %).
- Kandidáti: kompatibilní DC stanice do ~5 km od trasy (počítat objížďku tam a zpět).
- Algoritmus (z prototypu, funguje dobře): dokud nedojedu do cíle s rezervou → ze stanic dosažitelných s příjezdem ≥7 % vezmi ty v pozdější polovině dosahu a z nich **nejlevnější** (při shodě vzdálenější); nabij jen tolik, kolik je potřeba do cíle (+3 %, zaokrouhlit na 5 %), max. na nastavený cíl.
- Výstup: časová osa (start → zastávky → cíl) s příjezdovým %, nabitím na %, kWh, cenou, časem; součet ceny a času; tlačítko **Navigovat v Google Mapách se zastávkami** (`https://www.google.com/maps/dir/?api=1&origin=..&destination=..&waypoints=..`).
- Volitelně: porovnání „nejlevnější vs. nejrychlejší“ plán.

**Moje aplikace** – zaškrtávací seznam (E.ON ✓, PRE ✓, ČEZ Basic, MOL Plugee, „odebírám od PRE“), noční tarif E.ON automaticky podle plánovaného času příjezdu.

**Kontrola stojanu** – výběr výrobce/modelu → nabije / nenabije (tabulka v kap. 4).

**Moje stanice** – seznam označených Nabilo/Nenabilo, možnost smazat.

## 8. Technické požadavky

- Statická PWA (manifest + service worker, funguje offline pro mapu stanic), mobilní rozvržení, česky.
- Hosting zdarma: **GitHub Pages**, Cloudflare Pages nebo Vercel. Bez vlastního backendu.
- Klíč k routovací službě nesmí být v repozitáři natvrdo, pokud jde o tajný klíč: použij klíč s omezením na doménu, nebo jednoduchou serverless proxy (Cloudflare Worker). Uživateli vysvětli, jak klíč získat.
- Uživatelská data (zaškrtnuté aplikace, označené stanice, poslední SoC, místa) v localStorage; přidat export/import do souboru jako zálohu.
- Ceny, pravidla kompatibility a parametry auta v jednom konfiguračním souboru (`config.js`/`config.json`).

## 9. Akceptační testy

1. Na telefonu jde aplikaci přidat na plochu, „Moje poloha“ ukáže pozici.
2. Filtr „Nabije mě“ nezobrazí Lidl, Teslu ani 50kW ČEZ; zobrazí E.ON 75 kW jako ověřené.
3. Stanice E.ON 75 kW v aplikaci E.ON Drive ve dne = 9,50 Kč/kWh, v noci 8 Kč/kWh; Orlen UFC = 11 Kč kartou.
4. Praha → Ostrava v prosinci, start 35 %: trasa po D1 (~370 km), 2 zastávky u kompatibilních levných stanic, dojezd ≥10 %.
5. Stejná trasa v červenci potřebuje méně energie (16 vs. 20 kWh/100 km).
6. AC stanice se zásuvkou má štítek „🔌 vlastní kabel“.
7. Označení stanice „Nenabilo“ ji vyřadí z plánovače.

## 10. Postup

1. Založ projekt, převezmi data a pravidla, postav mapu s filtry a detailem (bez plánovače). Nasaď a dej uživateli odkaz k vyzkoušení.
2. Přidej GPS, geokódování a plánovač se skutečnou trasou.
3. PWA/offline, záloha dat, měsíční aktualizace registru.
4. Na konci uživateli shrň, jak aplikaci aktualizovat (nový registr, změna cen).
