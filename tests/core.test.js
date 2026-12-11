// Spuštění: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
require(path.join(__dirname, '../js/config.js'));
const C = require(path.join(__dirname, '../js/core.js'));
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/stations.json'), 'utf8'));

const enabled = { eon: true, pre: true, cez: false, mol: false };
const day = new Date(2026, 11, 10, 14, 0);   // prosinec, den
const night = new Date(2026, 11, 10, 23, 0); // prosinec, noc

function stationsWithVerdicts() {
  const base = C.mergeKnown(C.buildFromRows(data.rows), CONFIG.knownStations);
  for (const s of base) Object.assign(s, { v: C.verdictOf(s, {}).v });
  return base;
}

test('E.ON 75 kW: E.ON Drive den 9,50, noc 8', () => {
  const st = { src: 'known', net: 'eon', dc: 75, ac: 0, kw: 75, op: 'E.ON' };
  const day9 = C.offersFor(st, { ac: false, night: false, enabled });
  const night8 = C.offersFor(st, { ac: false, night: true, enabled });
  assert.equal(day9[0][0], 'E.ON Drive');
  assert.equal(day9[0][1], 9.5);
  assert.equal(night8[0][1], 8);
});

test('Orlen UFC: nejlevněji kartou 11 Kč', () => {
  const st = { src: 'known', net: 'orlen', dc: 150, ac: 0, kw: 150, op: 'ORLEN' };
  const o = C.offersFor(st, { ac: false, night: false, enabled });
  assert.equal(o[0][1], 11);
  assert.equal(o[0][0], 'kartou bez aplikace');
});

test('PRE Start Silver snižuje cenu u PRE stanice', () => {
  const st = { src: 'known', net: 'pre', dc: 100, ac: 0, kw: 100, op: 'Pražská energetika' };
  const std = C.bestPrice(st, { ac: false, enabled, silver: false });
  const sil = C.bestPrice(st, { ac: false, enabled, silver: true });
  assert.ok(sil[1] < std[1]);
});

test('Kompatibilita podle pravidel', () => {
  const v = (op, dc) => C.verdictOf({ op, net: C.netOf(op), dc, ac: 0, kw: dc, src: 'mpo' }, {}).v;
  assert.equal(v('E.ON Drive Infrastructure CZ', 75), 'ok');
  assert.equal(v('Lidl', 150), 'bad');
  assert.equal(v('Tesla', 250), 'bad');
  assert.equal(v('IONITY', 350), 'lik');
  assert.equal(v('ČEZ, a. s.', 50), 'no');
  assert.equal(v('E.ON Česká republika s.r.o.', 50), 'no');
  assert.equal(v('E.ON Drive Infrastructure CZ', 50), 'chk');
  assert.equal(v('Pražská energetika, a.s.', 100), 'lik');
  assert.equal(v('Shell', 150), 'ok');
  assert.equal(v('E.ON Drive Infrastructure CZ', 75), 'ok');
  assert.equal(v('ČEZ, a. s.', 100), 'ok');
  assert.equal(v('Neznámý provozovatel', 200), 'ok');
  assert.equal(v('Neznámý provozovatel', 60), 'chk');
  assert.equal(v('Neznámý provozovatel', 120), 'chk');
  assert.equal(v('Neznámý provozovatel', 0), 'ac');
});

test('Označení uživatele přebije pravidla', () => {
  const st = { op: 'Lidl', net: 'lidl', dc: 150, ac: 0, kw: 150, src: 'mpo', x: 14, y: 50, addr: 'A' };
  st.key = C.keyOf(st);
  const v = C.verdictOf(st, { [st.key]: { ok: '1' } }).v;
  assert.equal(v, 'my');
});

test('Spotřeba: zima 20, léto 16 podle data', () => {
  assert.equal(C.isWinter(new Date(2026, 11, 1)), true);
  assert.equal(C.isWinter(new Date(2026, 6, 1)), false);
});

test('Nabíjení: 180 kW stojan, 10–80 % trvá ~ 20–25 min', () => {
  const min = C.chargeMinutes(C.kwhFor(10, 80), 180, 10, 80);
  assert.ok(min > 15 && min < 30, 'min=' + min);
});

function routeSegments(a, b, mw) {
  // Přímá úsečka – zjednodušená trasa po dálnici pro test plánovače
  const n = 120, segs = [];
  for (let i = 0; i < n; i++) {
    const p = { x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n };
    const q = { x: a.x + (b.x - a.x) * (i + 1) / n, y: a.y + (b.y - a.y) * (i + 1) / n };
    segs.push({ a: p, b: q, d: C.km(p, q), mw });
  }
  return segs;
}

test('Praha → Ostrava v prosinci, start 35 %: 2 zastávky, dojezd ≥ 10 %', () => {
  const A = { x: 14.42, y: 50.08 }, B = { x: 18.26, y: 49.83 };
  const plan = C.planRoute({
    segments: routeSegments(A, B, true), totalKm: 370, startSoc: 35, chargeTo: 80, reserve: 10, minArr: 7,
    stations: stationsWithVerdicts(), depart: day, winter: true, silver: false, enabled,
  });
  assert.equal(plan.fail, null, plan.fail);
  assert.equal(plan.stops.length, 2, 'zastávek: ' + plan.stops.length);
  assert.ok(plan.finish >= 10, 'dojezd ' + plan.finish);
  for (const t of plan.stops) assert.ok(t.arr >= 7, 'příjezd ' + t.arr);
  assert.ok(Math.abs(plan.km - 370) < 1, 'km ' + plan.km);
});

test('Léto potřebuje méně energie než zima na stejné trase', () => {
  const A = { x: 14.42, y: 50.08 }, B = { x: 18.26, y: 49.83 };
  const common = { segments: routeSegments(A, B, true), startSoc: 90, chargeTo: 80, reserve: 10, minArr: 7, stations: [], depart: day, enabled };
  const w = C.planRoute({ ...common, winter: true });
  const s = C.planRoute({ ...common, winter: false });
  assert.ok(s.ecum < w.ecum);
  assert.ok(Math.abs(w.ecum / s.ecum - 20 / 16) < 0.01);
});

test('Parser registru MPO vrací řádky a datum', () => {
  const rows = [
    ['Stanice', 'k 31. 8. 2026'], [], [], [], [], [], ['', '', '', '', '', '', 'LAT', 'LON'],
    [null, 'Praha', 'x', 'Ulice 1', 'Praha', 'Den', 14.4, 50.1, 'Mo', 'E.ON Drive Infrastructure CZ',
      'DC', '75 kW', 'CCS2', 'x', 'x'],
  ];
  // jednoduché ověření, že parser nespadne a najde datum
  const r = C.parseMpo(rows);
  assert.equal(r.at, '31. 8. 2026');
});

test('Nejlevněji vs. nejrychleji: obě trasy dojedou, rychlejší není pomalejší', () => {
  const A = { x: 14.42, y: 50.08 }, B = { x: 18.26, y: 49.83 };
  const cmp = C.comparePlans({
    segments: routeSegments(A, B, true), totalKm: 370, startSoc: 35, chargeTo: 80, reserve: 10, minArr: 7,
    stations: stationsWithVerdicts(), depart: day, winter: true, silver: false, enabled,
  });
  assert.equal(cmp.cheap.fail, null);
  assert.equal(cmp.fast.fail, null);
  assert.ok(cmp.fast.finish >= 10, 'fast dojezd ' + cmp.fast.finish);
  assert.ok(cmp.timeSavedMin >= -1, 'čas rozdíl ' + cmp.timeSavedMin);
  assert.equal(cmp.cheap.mode, 'cheap');
  assert.equal(cmp.fast.mode, 'fast');
});

test('GPX: body mají jméno a souřadnice, text je escapovaný', () => {
  const g = C.buildGpx('Test & cesta', [{ name: 'Penny <A>', lat: 48.97, lon: 14.47, desc: 'ok' }]);
  assert.match(g, /<gpx version="1.1"/);
  assert.match(g, /<wpt lat="48.970000" lon="14.470000"><name>Penny &lt;A&gt;<\/name>/);
  assert.match(g, /<metadata><name>Test &amp; cesta<\/name>/);
});

test('kalibrace spotřeby z dnešní jízdy: 20 kWh, 90 km okresy + 30 km dálnice ≈ 15,5 kWh/100 km', () => {
  const b = CORE.calibrateBase(20, 90, 30);
  assert.ok(Math.abs(b - 15.504) < 0.01, 'vyšlo ' + b);
  assert.equal(CORE.calibrateBase(0, 90, 30), null);
  assert.equal(CORE.calibrateBase(20, 0, 0), null);
});
