/*
 * CORE – čistá logika bez DOM (ceny, kompatibilita, plánovač trasy).
 * Pravidla a ceny jsou v config.js. Tento soubor se běžně neupravuje.
 */
(function (root) {
  const CFG = (typeof CONFIG !== 'undefined' ? CONFIG : root.CONFIG);
  const R = 6371;
  const rad = Math.PI / 180;

  function km(a, b) {
    const dLa = (b.y - a.y) * rad, dLo = (b.x - a.x) * rad;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.y * rad) * Math.cos(b.y * rad) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function netOf(op) {
    const s = String(op || '');
    for (const [net, re] of CFG.networks) if (re.test(s)) return net;
    return null;
  }

  // Jednoznačný klíč stanice – podle něj se ukládají označení „Nabilo“.
  function keyOf(st) {
    if (st.src === 'known') return 'known:' + st.name;
    return `${st.x.toFixed(5)},${st.y.toFixed(5)}|${st.op || ''}|${st.addr || st.name || ''}`;
  }

  // Stav kompatibility: nejdřív označení uživatele, pak známé stanice, pak pravidla.
  function verdictOf(st, marks) {
    const m = marks && marks[st.key];
    if (m) return { v: m.ok === '1' ? 'my' : 'myno', why: null };
    if (!st.dc) return { v: 'ac', why: CFG.acOnlyWhy };
    if (st.known) return { v: st.known.v, why: st.known.why || null };
    for (const r of CFG.compatRules) {
      if (r.when(st)) return { v: r.v, why: r.why };
    }
    return { v: 'chk', why: 'Ověř štítek stojanu.' };
  }

  // Přijde-li z registru MPO řádek [ulice, obec, provozovatel, ccs_kw, ac_kw, ac_bez_kabelu, lon, lat, provoz]
  function stationFromRow(r, i) {
    const dc = +r[3] || 0, ac = +r[4] || 0;
    const op = r[2] || '';
    const st = {
      src: 'mpo', id: 'r' + i,
      name: op.replace(/\s*(,|a\.\s?s\.|s\.\s?r\.\s?o\.|spol\.).*$/i, '').trim() || 'Stanice',
      addr: r[0] || '', city: r[1] || '', op, net: netOf(op),
      dc, ac, acCable: ac ? (r[5] === 1 ? 'zasuvka' : r[5] === 0 ? 'kabel' : null) : null,
      x: +r[6], y: +r[7], hours: r[8] || '',
    };
    st.kw = dc || ac;
    st.key = keyOf(st);
    return st;
  }

  function buildFromRows(rows) {
    return (rows || []).map(stationFromRow);
  }

  // Známé stanice: spojí se s nejbližší stanicí z registru (stejná síť, do 4 km), jinak se přidají samostatně.
  function mergeKnown(stations, known) {
    const out = stations.slice();
    for (const k of known) {
      const kst = { src: 'known', name: k.name, city: k.city || '', addr: '', op: k.op, net: netOf(k.op), dc: k.kw, ac: 0,
        x: k.x, y: k.y, kw: k.kw, hw: k.hw, hours: '', known: { v: k.v, why: k.note || null } };
      let best = null, bd = 4;
      for (const s of stations) {
        if (!s.dc || s.net !== kst.net) continue;
        if (s.dc < Math.min(kst.dc, 150) * 0.5) continue;
        const d = km(kst, s);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) {
        best.hw = k.hw; best.known = kst.known; best.note = k.note || null;
      } else {
        kst.key = keyOf(kst);
        out.push(kst);
      }
    }
    return out;
  }

  // Ceny – [AC, DC, UFC] nebo funkce / {std, silver}
  function resolvePrice(entry, ctx) {
    if (entry == null) return null;
    if (typeof entry === 'function') { const v = entry(ctx); return v == null ? null : v; }
    if (entry.std) entry = ctx.silver ? entry.silver : entry.std;
    const v = entry[ctx.cls];
    return v == null ? null : v;
  }

  // Nabídky pro stanici: seznam [název, cena] od nejlevnější.
  // ctx = { ac, night, silver, enabled: {eon:true,...} }
  function offersFor(st, ctx) {
    if (st.src === 'manual') return [['tvoje cena', st.price]];
    if (!st.net) return [];
    const kw = ctx.ac ? (st.ac || st.kw) : (st.dc || st.kw);
    const cls = ctx.ac ? 0 : (kw >= 150 ? 2 : 1);
    const c = { cls, kw, night: !!ctx.night, silver: !!ctx.silver };
    const out = [];
    const add = (name, entry) => {
      const p = resolvePrice(entry && entry[st.net] !== undefined ? entry[st.net] : undefined, c);
      if (p != null) out.push([name, p]);
    };
    for (const app of CFG.apps) {
      if (!ctx.enabled || !ctx.enabled[app.id]) continue;
      add(app.name, app.prices);
    }
    add(CFG.adHoc.name, CFG.adHoc.prices);
    return out.sort((a, b) => a[1] - b[1]);
  }

  function bestPrice(st, ctx) {
    const o = offersFor(st, ctx);
    return o.length ? o[0] : null;
  }

  // Doba nabíjení od % do % (min)
  function chargeMinutes(kwh, dcKw, fromSoc, toSoc) {
    const cap = CFG.car.batteryKwh, ch = CFG.charging;
    const pw = Math.min(dcKw * ch.stationFactor, ch.maxKw);
    const hi = Math.max(0, toSoc - Math.max(ch.highSocFrom, fromSoc)) / 100 * cap;
    const lo = kwh - hi;
    return (lo / pw + hi / (pw * ch.highSocFactor)) * 60;
  }

  function kwhFor(fromPct, toPct) {
    return Math.max(0, toPct - fromPct) / 100 * CFG.car.batteryKwh;
  }

  /* Z naměřené spotřeby na jízdě spočítá základní spotřebu (kWh/100 km) pro 'po okresech'.
   * Dálniční km se počítají koeficientem motorwayFactor. */
  function calibrateBase(kwh, kmRural, kmMw) {
    const eff = (+kmRural || 0) + (+kmMw || 0) * CFG.consumption.motorwayFactor;
    if (!(kwh > 0) || !(eff > 0)) return null;
    return kwh * 100 / eff;
  }

  function isWinter(date) {
    return CFG.consumption.winterMonths.includes(date.getMonth());
  }

  function isNight(date) {
    const h = date.getHours();
    return h >= 20 || h < 8;
  }

  // Vzdálenost bodu od úsečky (km) a poloha podél trasy (km)
  function projectOnSeg(p, g, kx, ky) {
    const ax = g.a.x * kx, ay = g.a.y * ky;
    const bx = g.b.x * kx - ax, by = g.b.y * ky - ay;
    const px = p.x * kx - ax, py = p.y * ky - ay;
    const L2 = bx * bx + by * by || 1;
    const t = Math.max(0, Math.min(1, (px * bx + py * by) / L2));
    const perp = Math.hypot(px - t * bx, py - t * by);
    return { perp, d: t * g.d };
  }

  /*
   * Plánovač. segments = [{a:{x,y}, b:{x,y}, d (km), mw (dálnice), h (hodiny)}]
   * o = { segments, startSoc, chargeTo, reserve, minArr, stations, depart (Date),
   *       winter, totalKm (volitelné – přepíše délku), silver, enabled, minKw }
   */
  function planRoute(o) {
    const cap = CFG.car.batteryKwh, C = CFG.consumption, RT = CFG.route;
    // baseOverride (kWh/100 km) má přednost, pokud uživatel změřil spotřebu na dnešní jízdě
    const base = (o.baseOverride > 0 ? o.baseOverride : (o.winter ? C.winter : C.summer)) / 100;
    const raw = o.segments.reduce((a, g) => a + g.d, 0) || 1;
    const scale = o.totalKm > 0 ? o.totalKm / raw : 1;
    const segs = [];
    let c0 = 0, e0 = 0, t0 = 0, mwKm = 0;
    for (const s of o.segments) {
      if (!(s.d > 0)) continue;
      const d = s.d * scale;
      const e = base * (s.mw && o.motorwayOn !== false ? C.motorwayFactor : 1);
      const h = (s.h || d / RT.avgSpeedKmh) * scale;
      segs.push({ a: s.a, b: s.b, d, mw: !!s.mw, e, h, c0, e0, t0 });
      c0 += d; e0 += d * e; t0 += h;
      if (s.mw) mwKm += d;
    }
    const D = c0, ecum = e0, tcum = t0;
    const Eat = d => {
      for (const g of segs) if (d <= g.c0 + g.d) return g.e0 + (d - g.c0) * g.e;
      return ecum;
    };
    const Tat = d => {
      for (const g of segs) if (d <= g.c0 + g.d) return g.t0 + (d - g.c0) / (g.d || 1) * g.h;
      return tcum;
    };
    const lat0 = segs.length ? (segs[0].a.y) : 50;
    const kx = 111.32 * Math.cos(lat0 * rad), ky = 110.57;

    // Kandidáti: rychlé DC stanice do 5 km od trasy, které mohou nabít
    const cands = [];
    for (const s of o.stations) {
      if (s.x == null || !(s.dc >= (o.minKw || RT.minStationKw))) continue;
      if (!['ok', 'lik', 'my'].includes(s.v)) continue;
      let best = null;
      for (const g of segs) {
        const pr = projectOnSeg({ x: s.x, y: s.y }, g, kx, ky);
        if (!best || pr.perp < best.perp) best = { perp: pr.perp, d: g.c0 + pr.d };
      }
      if (best && best.perp <= RT.maxDetourKm && best.d > 3 && best.d < D - 3) {
        cands.push({ s, d: best.d, perp: best.perp, half: best.perp * 2 * 1.3 / 2 * base });
      }
    }

    let pos = 0, soc = o.startSoc, carry = 0, chargeMin = 0;
    const stops = [];
    let fail = null;
    const mode = o.mode === 'fast' || o.mode === 'mid' ? o.mode : 'cheap';
    const ctxAt = (date) => ({ ac: false, night: isNight(date), silver: o.silver, enabled: o.enabled });
    // Výpočet jedné zastávky: kolik % přijedeš, kam nabiješ a jak dlouho to trvá
    const calc = c => {
      const arrK = (Eat(c.d) - Eat(pos)) + carry + c.half;
      const arrSoc = soc - arrK / cap * 100;
      const R = ecum - Eat(c.d) + c.half;
      const needS = o.reserve + R / cap * 100 + 3;
      const tgt = Math.max(arrSoc + 5, Math.min(o.chargeTo, Math.ceil(needS / 5) * 5));
      const kwh = (tgt - arrSoc) / 100 * cap;
      const min = chargeMinutes(kwh, c.s.dc, arrSoc, tgt);
      const detMin = c.perp * 2 * 1.3 / RT.avgSpeedKmh * 60;
      return { arrSoc, tgt, kwh, min, detMin };
    };
    for (let i = 0; i < RT.maxStops; i++) {
      const need = (ecum - Eat(pos)) + carry;
      if ((soc - o.reserve) / 100 * cap >= need) break;
      const avail = (soc - o.minArr) / 100 * cap;
      const cs = cands.filter(c => c.d > pos + 5 && (Eat(c.d) - Eat(pos)) + carry + c.half <= avail);
      if (!cs.length) {
        fail = `Za ${Math.round(pos)} km nenacházím v dosahu kompatibilní stanici${o.stations.length ? '' : ' – načti registr stanic'}.`;
        break;
      }
      const far = Math.max(...cs.map(c => c.d));
      const late = cs.filter(c => c.d >= pos + (far - pos) * 0.5);
      const pool = late.length ? late : cs;
      let pick = null, pickKey = Infinity, pickInfo = null;
      for (const c of pool) {
        const k = calc(c);
        const when = new Date(o.depart.getTime() + (Tat(c.d) * 3600 + chargeMin * 60) * 1000);
        const bp = bestPrice(c.s, ctxAt(when));
        const price = bp ? bp[1] : null;
        // nejlevněji: nejnižší cena; nejrychleji: nejkratší nabíjení + objížďka
        const pr = price == null ? 99 : price;
        // nejlevněji: cena; nejrychleji: čas; zlatý střed: cena + čas (minuta čekání má cenu balancePerMin)
        const key = mode === 'fast' ? k.min + k.detMin
          : mode === 'mid' ? pr + (k.min + k.detMin) * RT.balancePerMin
          : pr;
        const tie = pick && key === pickKey && c.d > pick.d;
        if (!pick || key < pickKey || tie) {
          pick = c; pickKey = key;
          pickInfo = { ...k, price, app: bp ? bp[0] : null, when };
        }
      }
      const c = pick, k = pickInfo;
      stops.push({ s: c.s, d: c.d, perp: c.perp, arr: k.arrSoc, tgt: k.tgt, kwh: k.kwh, min: k.min,
        price: k.price, app: k.app, when: k.when });
      chargeMin += k.min;
      pos = c.d; carry = c.half; soc = k.tgt;
    }
    const finish = soc - (ecum - Eat(pos) + carry) / cap * 100;
    const totalKwh = stops.reduce((a, t) => a + t.kwh, 0);
    const totalCost = stops.reduce((a, t) => a + (t.price == null ? 0 : t.price * t.kwh), 0);
    const unknownPrice = stops.some(t => t.price == null);
    return {
      km: D, mwKm, ecum, tcum, stops, finish, fail, totalKwh, totalCost, unknownPrice,
      totalMin: chargeMin, segs, mode,
    };
  }

  // Porovnání: nejlevněji vs. nejrychleji (čas = jízda + nabíjení + objížďky)
  function comparePlans(o) {
    const cheap = planRoute({ ...o, mode: 'cheap' });
    const fast = planRoute({ ...o, mode: 'fast' });
    const mid = planRoute({ ...o, mode: 'mid' });
    const total = p => p.tcum * 60 + p.totalMin;
    return {
      cheap, mid, fast,
      timeSavedMin: Math.round(total(cheap) - total(fast)),   // kladné = rychlejší je rychlejší
      extraCost: Math.round(fast.totalCost - cheap.totalCost), // kladné = rychlejší je dražší
    };
  }

  // Hledání obce: nejdřív přesná shoda, pak začátek, pak část názvu
  function findTown(q, list) {
    const t = String(q || '').trim().toLowerCase();
    if (!t) return null;
    const norm = s => s.toLowerCase();
    const exact = list.find(x => norm(x.n) === t); if (exact) return exact;
    const starts = list.find(x => norm(x.n).startsWith(t)); if (starts) return starts;
    return list.find(x => norm(x.n).includes(t)) || null;
  }

  // Čtení registru MPO z pole řádků (aoa) – port scripts/mpo_to_json.py
  function parseMpo(rows) {
    const num = v => { if (typeof v === 'number') return v; const m = String(v ?? '').replace(',', '.').match(/\d+(\.\d+)?/); return m ? +m[0] : 0; };
    const hi = rows.findIndex(r => r && String(r[6] || '').toUpperCase().startsWith('LAT'));
    if (hi < 0) throw new Error('Neznámý formát – chybí sloupec LAT');
    const out = [];
    for (const r of rows.slice(hi + 1)) {
      if (!r) continue;
      if (String(r[1] || '').startsWith('2. ')) break;
      let la = num(r[6]), lo = num(r[7]);
      if (la >= 12 && la <= 19.5 && lo >= 48 && lo <= 51.5) [la, lo] = [lo, la];
      if (!(la >= 48.4 && la <= 51.2 && lo >= 11.8 && lo <= 19.1)) continue;
      let dc = 0, ac = 0, cab = null;
      for (let k = 0; k < 3; k++) {
        const t = String(r[12 + 5 * k] || '').trim().toUpperCase();
        const kw = num(r[13 + 5 * k]), st = String(r[14 + 5 * k] || '').toUpperCase(), c = String(r[15 + 5 * k] || '').toLowerCase();
        if (!t) continue;
        if ((t === 'DC' || t === 'UFC') && st.includes('CCS')) dc = Math.max(dc, kw);
        if (t === 'AC' && st.includes('TYP')) { ac = Math.max(ac, kw); cab = (cab || false) || c.includes('kabel'); }
      }
      if (!dc && !ac) continue;
      let h = String(r[5] || '').trim();
      if (/^(24\/7|nonstop)?$/i.test(h.replace(/\s/g, ''))) h = '';
      out.push([String(r[1] || '').trim(), String(r[4] || '').trim(), String(r[9] || '').trim(),
        Math.round(dc), Math.round(ac * 10) / 10, ac ? (cab ? 0 : 1) : -1, +lo.toFixed(5), +la.toFixed(5), h.slice(0, 40)]);
    }
    const t = String(rows[0]?.[1] || '').match(/k\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/);
    return { at: t ? t[1] : '', rows: out };
  }

  // GPX soubor s body (zastávky) – otevře ho většina navigací a telefonů
  function buildGpx(name, pts) {
    const x = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
    const wpts = pts.map(p => `  <wpt lat="${(+p.lat).toFixed(6)}" lon="${(+p.lon).toFixed(6)}"><name>${x(p.name)}</name>${p.desc ? `<desc>${x(p.desc)}</desc>` : ''}</wpt>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Nabíjení C10 800V" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${x(name)}</name></metadata>\n${wpts}\n</gpx>\n`;
  }

  const API = {
    buildGpx, km, netOf, keyOf, verdictOf, stationFromRow, buildFromRows, mergeKnown,
    offersFor, bestPrice, chargeMinutes, kwhFor, isWinter, isNight, calibrateBase,
    planRoute, comparePlans, findTown, parseMpo,
  };
  root.CORE = API;
  if (typeof module !== 'undefined') module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
