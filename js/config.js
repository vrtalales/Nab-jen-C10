/*
 * KONFIGURACE – jediné místo, kde se mění parametry auta, ceny,
 * pravidla kompatibility a seznam stojanů.
 *
 * Ceny jsou v Kč/kWh včetně DPH, bez paušálů.
 * Třídy cen: [AC, DC do 149 kW, UFC od 150 kW]. Hodnota null = síť tuto třídu nenabízí.
 * Změnu ceníku udělej tady a pak aplikaci znovu nasaď (viz docs/NAVOD.md).
 */
(function (g) {
  g.CONFIG = {
    // Verze dat a cen – zobrazuje se v aplikaci.
    priceValidity: 'Ceníky: E.ON Drive 1. 4. 2026, PRE od 1. 7. 2026, ČEZ futurego od 1. 10. 2026, Orlen/Shell/MOL podle wattbox.cz (11/2026). Ceníky se mění, ověř v aplikaci provozovatele.',

    car: {
      model: 'Leapmotor C10 800V',
      batteryKwh: 81.9,        // netto
      maxDcKw: 180,            // štítkový maximum; reálně ~190 kW špička
      minStationVolts: 750,    // nemá booster – stojan musí dodat nad 750 V
      acMaxKw: 11,
    },

    consumption: {
      winter: 20,              // kWh/100 km, listopad–únor
      summer: 16,              // kWh/100 km, ostatní měsíce
      winterMonths: [10, 11, 0, 1], // JS měsíce: 0 = leden
      motorwayFactor: 1.3,     // +30 % na dálničních úsecích
    },

    defaults: {
      soc: 80,                 // baterie na startu (%)
      chargeTo: 80,            // nabíjet na (%)
      reserve: 10,             // rezerva v cíli (%)
      minArrival: 7,           // min. příjezd na stanici (%)
      rangeFrom: 10,           // rozsah pro výpočet ceny v seznamu (%)
      rangeTo: 80,
    },

    charging: {
      maxKw: 150,              // strop výkonu pro C10
      stationFactor: 0.9,      // využití výkonu stojanu
      highSocFrom: 80,         // nad touto hodnotou SoC …
      highSocFactor: 0.4,      // … jen 40 % výkonu
    },

    route: {
      maxDetourKm: 5,          // stanice nejdál 5 km od trasy
      minStationKw: 40,        // slabší DC stojany do plánu nedávám
      maxStops: 12,
      // routovací servery: zkusí se postupně, když první nevrátí trasu
      osrmUrls: [
        'https://router.project-osrm.org/route/v1/driving/',
        'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
      ],
      nominatimUrl: 'https://nominatim.openstreetmap.org/search',
      avgSpeedKmh: 90,         // záložní odhad času, když trasa z OSRM nepřijde
      fallbackRoadFactor: 1.25, // záložní odhad délky, když trasa z OSRM nepřijde
      balancePerMin: 0.15,      // zlatý střed: 1 minuta čekání = 0,15 Kč/kWh navíc
    },

    // Aplikace a jejich ceny. Pořadí = pořadí v aplikaci.
    // `default` = zaškrtnuto po prvním spuštění. Ad hoc (kartou) se počítá vždy.
    apps: [
      {
        id: 'eon', name: 'E.ON Drive', default: true,
        prices: {
          // E.ON vlastní: den / noc, podle výkonu (≤100, 101–200, 201–400 kW)
          eon: c => c.cls === 0 || c.kw <= 100 ? (c.night ? 8 : 9.5)
                   : c.kw <= 200 ? (c.night ? 10 : 13) : (c.night ? 12 : 16.9),
          cez: [13, 17, 23],
          pre: [12, 17, 18.5],
          shell: [null, 17, 17],
          ionity: [23, 23, 23],
          tb: [14, 19, 22],
          innogy: [9.5, 13.5, 13.5],
          mol: [16, 21.5, 21.6],
        },
      },
      {
        id: 'pre', name: 'PRE Start', default: true,
        // Silver = zákazník PRE (zadarmo). Zapínáš v nastavení aplikací.
        prices: {
          pre: { std: [9, 12, 14], silver: [8, 11, 13] },
          eon: [13, 18, 21],
          cez: [12, 19, 26],
          shell: [17, 17, 17],
          innogy: [11, 18, 18],
          ionity: [25, 25, 25],
          orlen: [13, 13, 13],
        },
      },
      {
        id: 'cez', name: 'ČEZ futurego Basic', default: false,
        prices: {
          cez: [9.9, 12.9, 15.9],
          eon: [13.7, 18.7, 22.7],
          pre: [12.7, 18.7, 19.7],
          ionity: [22.7, 22.7, 22.7],
          shell: [16.7, 16.7, 16.7],
          orlen: [16.7, 16.7, 16.7],
          innogy: [12.7, 19.7, 19.7],
        },
      },
      {
        id: 'mol', name: 'MOL Plugee', default: false,
        prices: {
          mol: [8.3, 13, 14],
        },
      },
    ],

    // Platba kartou bez aplikace – vždy se počítá.
    adHoc: {
      id: 'adhoc', name: 'kartou bez aplikace',
      prices: {
        orlen: [null, 11, 11],
        shell: [null, 15, 15],
        cez: [11.9, 16.9, 22.9],
        eon: c => c.kw <= 100 ? (c.night ? 8.5 : 10.5) : c.kw <= 200 ? (c.night ? 11 : 14.5) : (c.night ? 14 : 19.9),
        ionity: [null, 21, 21],
        mol: [null, 14.5, 15.5],
        tb: [null, 17.8, 17.8],
      },
    },

    // Síť podle názvu provozovatele v registru (první shoda vyhrává).
    networks: [
      ['eon', /e\.?\s?on/i],
      ['ionity', /ionity/i],
      ['pre', /pražsk|\bpre\b/i],
      ['orlen', /orlen/i],
      ['cez', /čez|\bcez\b|kaufland|benzina/i],
      ['shell', /shell/i],
      ['mol', /\bmol\b/i],
      ['lidl', /lidl/i],
      ['tb', /teplárny brno|teplarny brno/i],
      ['innogy', /innogy/i],
      ['tesla', /tesla/i],
    ],

    // Pravidla kompatibility – PRVNÍ shoda vyhrává (pořadí podle zadání).
    // s = { op: provozovatel, net: síť, kw: DC kW }
    compatRules: [
      { v: 'bad', why: 'Tvoje zkušenost: stojan Lidl nenabil.',
        when: s => s.net === 'lidl' },
      { v: 'bad', why: 'Tesla nenabíjí C10 (Supercharger V2/V3, max. ~500 V). Ověřeno: nefunguje.',
        when: s => s.net === 'tesla' },
       { v: 'lik', why: 'Ionity staví jen stojany do 920–1000 V.',
        when: s => s.net === 'ionity' },
     { v: 'ok',  why: 'Tvoje zkušenost: E.ON rychlonabíječky nabíjejí.',
        when: s => s.net === 'eon' && s.kw > 50 },
      { v: 'ok',  why: 'Tvoje zkušenost: ČEZ rychlonabíječky (nad 50 kW) nabíjejí.',
        when: s => s.net === 'cez' && s.kw > 50 },
      { v: 'ok',  why: 'Tvoje zkušenost: stanice 150 kW a více nabíjí i u ostatních provozovatelů se stejným typem.',
        when: s => s.kw >= 150 },
      { v: 'ok',  why: 'Tvoje zkušenost: rychlonabíječky Shell, MOL a Orlen s autem fungují.',
        when: s => ['shell', 'mol', 'orlen'].includes(s.net) && s.kw > 50 },
      { v: 'no',  why: 'Starší 50kW stojany E.ON Česká republika jsou typicky ABB na 500 V – spíš nenabije.',
        when: s => /e\.?\s?on\s+česk/i.test(s.op) && s.kw <= 50 },
      { v: 'chk', why: 'Novější 50kW DC wallbox E.ON bývá Alpitronic (do 1000 V), ale ověř štítek.',
        when: s => /e\.?\s?on\s+drive/i.test(s.op) && s.kw > 30 && s.kw <= 50 },
      { v: 'no',  why: 'DC wallbox do ~30 kW bývá do 500 V – spíš nenabije a je pomalý.',
        when: s => s.kw <= 30 },
      { v: 'no',  why: 'Starší 50kW stojany ČEZ jsou typicky ABB Terra 53/54 na 500 V – nenabije. Výjimka jen verze „HV“.',
        when: s => s.net === 'cez' && s.kw <= 50 },
      { v: 'lik', why: 'Tvoje zkušenost: PRE 50 kW u OMV nabíjelo.',
        when: s => s.net === 'pre' && s.kw > 30 && s.kw <= 50 },
      { v: 'lik', why: 'PRE staví rychlé stojany hlavně od Alpitronicu (do 1000 V).',
        when: s => s.net === 'pre' && s.kw > 50 && s.kw < 150 },
      { v: 'no',  why: '50kW stojany jsou často ABB Terra 53/54 na 500 V. Nabije jen verze „HV“ nebo Alpitronic – ověř štítek.',
        when: s => s.kw <= 50 },
      { v: 'chk', why: 'Výrobce neznámý – ověř štítek stojanu (sekce Kontrola stojanu).',
        when: () => true },
    ],
    // Stanice bez DC CCS (jen AC) dostanou stav „ac“ – řeší se před pravidly.
    acOnlyWhy: 'AC nabíjení funguje s každým autem, C10 bere max. 11 kW. Většinou je tu jen zásuvka – vezmi si vlastní kabel Typ 2 (Mennekes).',

    // Stavy: ok = ověřeno, lik = pravděpodobně ano, chk = ověřit, no = spíš ne,
    // bad = nefunguje, ac = jen AC, my / myno = tvoje označení Nabilo / Nenabilo.
    verdicts: {
      ok:   { label: 'Ověřeno – nabije', color: '#0b7a43' },
      lik:  { label: 'Pravděpodobně nabije', color: '#4fae6e' },
      chk:  { label: 'Ověř štítek', color: '#d08a00' },
      no:   { label: 'Spíš nenabije', color: '#e0601c' },
      bad:  { label: 'Nefunguje', color: '#c0262d' },
      ac:   { label: 'AC – jen pomalu, vlastní kabel', color: '#2f6fd6' },
      my:   { label: 'Nabilo – tvoje zkušenost', color: '#0b7a43' },
      myno: { label: 'Nenabilo – tvoje zkušenost', color: '#8b1a1a' },
    },

    // Stanice, které ověřil uživatel nebo test (nejvyšší priorita). Párují se s registrem podle sítě a blízkosti.
    knownStations: [
      { name: 'PRE OMV Jihlava (Znojemská)', city: 'Jihlava', x: 15.5932, y: 49.3857, kw: 150, hw: 'Alpitronic Hypercharger (upgrade 75→150 kW)', v: 'ok', op: 'PRE', note: 'Tvoje zkušenost: na OMV u Jihlavy nabíjel. Aplikace PRE ukazuje 150 kW.' },
      { name: 'PRE hub Novovysočanská', city: 'Praha 9', x: 14.5, y: 50.1, kw: 400, hw: 'Alpitronic HYC400', v: 'ok', op: 'PRE', note: 'Test fDrive.cz s C10 800V: až 190 kW.' },
      { name: 'ČEZ OC Letňany', city: 'Praha 9', x: 14.51, y: 50.13, kw: 150, hw: 'Ultrarychlá 150 kW', v: 'lik', op: 'ČEZ' },
      { name: 'Ionity Nupaky (Shell, D1/D0)', city: 'Nupaky', x: 14.6, y: 49.99, kw: 350, hw: 'Ionity (do 920–1000 V)', v: 'ok', op: 'IONITY' },
      { name: 'Ionity Beroun', city: 'Beroun', x: 14.07, y: 49.96, kw: 350, hw: 'Ionity', v: 'ok', op: 'IONITY' },
      { name: 'Ionity Lovosice', city: 'Lovosice', x: 14.05, y: 50.51, kw: 350, hw: 'Ionity', v: 'ok', op: 'IONITY' },
      { name: 'Ionity Pávov (OMV, D1 km 111)', city: 'Pávov', x: 15.57, y: 49.44, kw: 350, hw: 'Ionity', v: 'ok', op: 'IONITY' },
      { name: 'Ionity Ladná (D2)', city: 'Ladná', x: 16.87, y: 48.8, kw: 350, hw: 'Ionity', v: 'ok', op: 'IONITY' },
      { name: 'Ionity Ostrava', city: 'Ostrava', x: 18.22, y: 49.8, kw: 350, hw: 'Ionity', v: 'ok', op: 'IONITY' },
      { name: 'E.ON hub Sulejovice (D8)', city: 'Sulejovice', x: 14.04, y: 50.46, kw: 175, hw: 'ABB Terra HP 175 + Alpitronic 150', v: 'ok', op: 'E.ON' },
      { name: 'E.ON Rozvadov – sv. Kateřina (D5)', city: 'Rozvadov', x: 12.6, y: 49.67, kw: 175, hw: 'ABB 175 kW + Alpitronic 150 kW', v: 'ok', op: 'E.ON' },
      { name: 'E.ON hub Vystrkov (D1)', city: 'Vystrkov', x: 15.36, y: 49.55, kw: 400, hw: 'Alpitronic 300/400 kW + ABB 175 kW', v: 'ok', op: 'E.ON' },
      { name: 'E.ON Penny, Novohradská', city: 'České Budějovice', x: 14.49, y: 48.96, kw: 75, hw: 'Alpitronic 75 kW (+ DC wallbox 50 kW)', v: 'ok', op: 'E.ON', note: 'Tvoje ověřená 75kW stanice.' },
      { name: 'E.ON OC Terno', city: 'Český Krumlov', x: 14.32, y: 48.81, kw: 75, hw: 'Alpitronic 75 kW', v: 'ok', op: 'E.ON' },
      { name: 'E.ON Dolní Dvořiště', city: 'Dolní Dvořiště', x: 14.45, y: 48.65, kw: 75, hw: 'Alpitronic Hypercharger 75 kW', v: 'ok', op: 'E.ON' },
    ],

    // Rozpoznání hardwaru podle štítku. v = stav, t = poznámka.
    hardware: [
      { name: 'Alpitronic HYC50 / 150 / 200 / 300 / 400', v: 'ok', t: 'do 1000 V – nabije. Typické pro E.ON 75 kW, PRE a Ionity.' },
      { name: 'Ionity – jakýkoli stojan', v: 'ok', t: 'Ionity staví jen HPC stojany do 920–1000 V.' },
      { name: 'ABB Terra 54 HV', v: 'ok', t: '150–920 V – nabije, ale max. 50 kW. Hledej „HV“ na štítku.' },
      { name: 'ABB Terra 94 / 124 / 184', v: 'ok', t: 'do 920 V – nabije.' },
      { name: 'ABB Terra HP / Terra 360', v: 'ok', t: '150–920 V – nabije.' },
      { name: 'Ekoenergetyka Axon (ČEZ ultrarychlé)', v: 'ok', t: '150–1000 V – nabije.' },
      { name: 'Kempower', v: 'ok', t: 'do 1000 V – nabije.' },
      { name: 'Siemens CPC 50 / CPC 150', v: 'lik', t: 'do 920 V, nad 850 V snižuje výkon – nabije, spíš pomaleji.' },
      { name: 'ABB Terra 53', v: 'bad', t: 'max. 500 V – nenabije. Častý starší 50kW stojan.' },
      { name: 'ABB Terra 54 (bez HV)', v: 'bad', t: '200–500 V – nenabije. Vypadá stejně jako HV verze, proto hledej „HV“.' },
      { name: 'Tesla Supercharger V2 / V3', v: 'bad', t: 'max. ~500 V – nenabije, C10 nemá booster.' },
      { name: 'Circontrol Raption 50', v: 'no', t: 'pravděpodobně max. 500 V – spíš nenabije.' },
      { name: 'Efacec QC45', v: 'no', t: 'pravděpodobně max. 500 V – spíš nenabije.' },
      { name: 'Tritium RT50', v: 'no', t: 'pravděpodobně max. 500 V – spíš nenabije.' },
    ],

    // Města pro hledání v plánovači (bez internetu). Ostatní se hledají přes Nominatim.
    towns: [["Praha",14.42,50.08],["Brno",16.61,49.19],["Ostrava",18.26,49.83],["Plzeň",13.38,49.75],["Liberec",15.06,50.77],["Olomouc",17.25,49.59],["České Budějovice",14.47,48.97],["Hradec Králové",15.83,50.21],["Ústí nad Labem",14.03,50.66],["Pardubice",15.78,50.04],["Zlín",17.67,49.22],["Havířov",18.43,49.78],["Kladno",14.1,50.15],["Most",13.64,50.5],["Opava",17.9,49.94],["Frýdek-Místek",18.35,49.68],["Karviná",18.54,49.85],["Jihlava",15.59,49.4],["Teplice",13.82,50.64],["Děčín",14.21,50.78],["Karlovy Vary",12.87,50.23],["Chomutov",13.42,50.46],["Jablonec nad Nisou",15.17,50.72],["Mladá Boleslav",14.9,50.41],["Prostějov",17.11,49.47],["Přerov",17.45,49.46],["Česká Lípa",14.54,50.69],["Třebíč",15.88,49.22],["Třinec",18.67,49.68],["Tábor",14.66,49.41],["Znojmo",16.05,48.86],["Příbram",14.01,49.69],["Cheb",12.37,50.08],["Kolín",15.2,50.03],["Trutnov",15.91,50.56],["Písek",14.15,49.31],["Kroměříž",17.39,49.3],["Vsetín",17.99,49.34],["Šumperk",16.97,49.97],["Uherské Hradiště",17.46,49.07],["Břeclav",16.88,48.76],["Hodonín",17.13,48.85],["Litoměřice",14.13,50.53],["Havlíčkův Brod",15.58,49.61],["Nový Jičín",18.01,49.59],["Chrudim",15.8,49.95],["Strakonice",13.9,49.26],["Sokolov",12.64,50.18],["Klatovy",13.3,49.4],["Kutná Hora",15.27,49.95],["Jindřichův Hradec",15,49.14],["Beroun",14.07,49.96],["Žďár nad Sázavou",15.94,49.56],["Vyškov",17,49.28],["Blansko",16.64,49.36],["Náchod",16.16,50.42],["Benešov",14.69,49.78],["Mělník",14.47,50.35],["Domažlice",12.93,49.44],["Rakovník",13.73,50.1],["Louny",13.8,50.36],["Rokycany",13.59,49.74],["Pelhřimov",15.22,49.43],["Svitavy",16.47,49.76],["Nymburk",15.04,50.19],["Český Krumlov",14.32,48.81],["Prachatice",14,49.01],["Mikulov",16.64,48.81],["Lovosice",14.05,50.52],["Mariánské Lázně",12.7,49.96],["Jeseník",17.2,50.23],["Hranice",17.73,49.55],["Uherský Brod",17.65,49.02],["Kopřivnice",18.14,49.6],["Bohumín",18.36,49.9],["Říčany",14.65,49.99],["Slaný",14.09,50.23],["Kralupy nad Vltavou",14.31,50.24],["Turnov",15.16,50.59],["Otrokovice",17.53,49.21],["Sušice",13.52,49.23],["Třeboň",14.77,49],["Kaplice",14.5,48.74],["Čáslav",15.39,49.91],["Chotěboř",15.67,49.72],["Polička",16.27,49.71],["Velké Meziříčí",16.01,49.36],["Moravské Budějovice",15.81,49.05],["Dačice",15.44,49.08],["Jičín",15.35,50.44],["Semily",15.33,50.6],["Litovel",16.99,49.7],["Zábřeh",16.87,49.88],["Holešov",17.58,49.33],["Kyjov",17.12,49.01],["Vimperk",13.77,49.05],["Votice",14.64,49.64],["Mikulov",16.64,48.81]],
  };
})(typeof window !== 'undefined' ? window : globalThis);
