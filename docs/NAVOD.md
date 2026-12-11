# Návod: nasazení a údržba aplikace

Aplikace je obyčejná webová stránka. Nepotřebuje server ani účet, jen místo, kde je veřejně dostupná (GitHub Pages).

## 1. Nasazení na GitHub Pages (jednou)

1. Přihlas se na https://github.com (pokud nemáš účet, založ si ho zdarma).
2. Vpravo nahoře klikni na **+** → **New repository**.
3. Název: `nabijeni-c10`. Nastav **Public**. Klikni **Create repository**.
4. Na stránce repozitáře klikni na **uploading an existing file**, přetáhni **celou složku projektu** (včetně složek `js`, `css`, `data`, `vendor`, `icons`) a dole klikni **Commit changes**.
5. Otevři **Settings** → **Pages** (vlevo). Pod **Build and deployment** vyber *Source: Deploy from a branch*, *Branch: main*, složka */ (root)*. Klikni **Save**.
6. Za 1–2 minuty se objeví adresa `https://TVOJE-JMENO.github.io/nabijeni-c10/`. Ta je tvůj odkaz na aplikaci.

## 2. Přidání na plochu telefonu

- **iPhone (Safari):** otevři odkaz → tlačítko Sdílet (čtvereček se šipkou) → **Přidat na plochu**.
- **Android (Chrome):** otevři odkaz → tři tečky vpravo nahoře → **Přidat na plochu** (nebo *Nainstalovat aplikaci*).

## 3. Aktualizace registru stanic (jednou za měsíc)

Registr stanic vydává MPO zhruba jednou měsíčně.

1. Na https://mpo.gov.cz najdi **Energetika → Statistika → Statistika a evidence čerpacích a dobíjecích stanic** a stáhni nejnovější XLSX (soubor se jmenuje např. `Seznam_verDS_2026_08_31_v00.xlsx`).
2. Otevři aplikaci → záložka **Více** → **Nastavení a data** → **Nahrát novější soubor XLSX z MPO**.
3. Vyber stažený soubor. Aplikace ho použije jen v tvém telefonu.

Pro všechny telefony najednou: převeď soubor příkazem `python3 scripts/mpo_to_json.py <soubor.xlsx> data/stations.json`, nahraj nový `data/stations.json` na GitHub a zvyš `VERSION` v `sw.js` (např. `c10-v2`).

## 4. Změna cen nebo pravidel

Vše je v souboru **`js/config.js`**:
- `apps` – ceny aplikací (E.ON Drive, PRE, ČEZ, MOL). Čísla jsou v Kč/kWh, pořadí je [AC, DC do 149 kW, UFC od 150 kW]. `null` = nenabízí.
- `adHoc` – platba kartou bez aplikace.
- `compatRules` – pravidla, která stojan nabije (první shoda vyhrává).
- `car` a `consumption` – baterie, spotřeba v zimě a v létě, +30 % na dálnici.
- `knownStations` – stanice ověřené tebou nebo testem.

Po úpravě nahraj soubor znovu na GitHub a zvyš `VERSION` v `sw.js`, jinak se telefon může držet staré verze.

## 5. Zálohy dat

Značky „Nabilo / Nenabilo“, seznam vlastních stanic a nastavení jsou jen v tomto telefonu. V **Více → Nastavení a data → Uložit zálohu** si stáhni soubor. Při výměně telefonu ho nahraj přes **Obnovit ze zálohy**.

## 6. Testy

`node --test tests/` – ověří ceny, pravidla kompatibility a plánovač na akceptačních příkladech ze zadání.

## 7. Použití v autě (krok za krokem)

**Před jízdou (doma, 2 minuty):**
1. Otevři záložku **Trasa**.
2. Do pole **Kam** napiš město (např. Ostrava). Start nech prázdný – použije se tvoje poloha.
3. Nastav **Baterii na startu** posuvníkem a **Datum a čas odjezdu**.
4. Ťukni **Naplánovat nabíjení**.
5. Uvidíš dvě varianty vedle sebe: **💰 Nejlevněji** a **⚡ Nejrychleji**, nahoře rozdíl (např. „rychlejší o 47 min, dražší o 327 Kč“).
6. Vyber variantu a ťukni **Jedu tudy**.

**Během jízdy:**
1. Otevře se obrazovka pro řidiče s **další stanicí**, kolik procent přijedeš a kolik zaplatíš.
2. Ťukni na **🧭 Navigovat na stanici** – otevře se Google Mapy a navigují tě přímo k ní.
3. Po nabití ťukni na **✅ Nabito, jedu dál**. Aplikace přepne na další zastávku.
4. Na poslední stanici je tlačítko **🏁 Jsem v cíli**.

**Když něco nejde:**
- Přerušená cesta se uloží. Po zavření nebo po obnovení stránky najdeš v záložce Trasa tlačítko **Pokračovat**.
- Úplně zrušit cestu jde tlačítkem **Zrušit celou cestu** dole na obrazovce pro řidiče.
- Ať je telefon nahoře na držáku. Obrazovka se během jízdy nevypíná (pokud to prohlížeč podporuje).
- Bez signálu funguje mapa stanic a plán už spočítané cesty. Navigace v Google Mapách potřebuje data.

## 8. Bez dotyku telefonu (hlasem)

Aplikace sama přes hlasový příkaz nic neovládá. Ideální je připravit trasu doma a v autě jen navigovat hlasem.

**Varianta A – hlas z telefonu (nejjednodušší, funguje vždy):**
1. Doma naplánuj cestu v aplikaci, vyber variantu a ťukni **GPX pro auto**. Soubor se uloží do telefonu.
2. V autě telefon nech na držáku a řekni hlasovému asistentovi (Siri nebo Google): „Naviguj do Google Map ke stanici …“ nebo otevři v Google Mapách trasu z odkazu.
3. Při zastávce ťukni na obrazovku pro řidiče **Nabito, jedu dál**, až budeš mít ruce volné.

**Varianta B – displej auta (CarPlay / Android Auto):**
- Pokud C10 tyto systémy podporuje, navigace z telefonu se zobrazí na displeji auta a ovládáš ji hlasem z volantu. Ověř v manuálu nebo v nastavení vozu, jestli je CarPlay nebo Android Auto k dispozici.

**Varianta C – vestavěná navigace vozu:**
- Pokud umí načíst soubor GPX z USB nebo z aplikace výrobce, můžeš do ní nahrát GPX z tlačítka **GPX pro auto** a body se objeví jako cíle. Ověř v manuálu, jestli to vůz umí. Pokud ne, nepoužívej tuto variantu.

**Pojmenované stanice:**
1. Otevři stanici v mapě nebo v seznamu a do pole **Tvoje jméno** napiš třeba „Tábor – Penny“. Ťukni **Uložit jméno**.
2. Název se pak ukazuje všude v aplikaci a v GPX souboru.
3. V **Více → Moje stanice** ťukni **Exportovat moje stanice (GPX)**. Soubor můžeš nahrát do Google Map (Moje mapy → Importovat) a mít svoje stanice na jednom místě.

**Cíl do auta přes aplikaci Leapmotor (ověřeno uživatelem):**
1. V aplikaci ukaž stanici (detail nebo obrazovka pro řidiče) a ťukni na **📋 Zkopírovat cíl pro Leapmotor**.
2. Otevři v telefonu aplikaci Leapmotor a do hledání vlož souřadnice ze schránky (např. `49.53664, 15.33402`). Souřadnice fungují lépe než název.
3. Vyber výsledek a ťukni na **Odeslat do vozidla**. Ověř na displeji vozu, že se cíl objevil.

## Restaurace a kavárny u nabíječek

Aplikace umí ukázat, co je u nabíječky (do 300 m): restauraci, kavárnu nebo rychlé občerstvení. Data jsou z OpenStreetMap a ukládají se do souboru `data/food.json`.

**Jak je nahrát (jednou, a pak třeba jednou za měsíc):**
1. Na počítači otevři složku projektu a v příkazové řádce spusť:
   `python3 scripts/food_to_json.py`
2. Počkej několik minut, dokud skript nenapíše, kolik míst uložil.
3. Soubor `data/food.json` nahraj do repozitáře (commit a push), nebo ho dej do složky s aplikací.

**Co aplikace s tím dělá:**
- V seznamu můžeš řadit podle **nejnižšího výkonu** nebo podle **nejvíc jídla v okolí**.
- V detailu stanice vidíš, co je do 300 m, včetně názvu a vzdálenosti.
- U oběda (zaškrtni „zastávka na oběd“) se nabízejí DC stanice od 50 kW, u kterých je jídlo nejblíž.

**Co to neumí:** otevírací doby a aktuální stav restaurací. Před zastávkou to ověř na mapě.
