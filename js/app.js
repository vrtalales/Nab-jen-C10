/*
 * APLIKACE – uživatelské rozhraní. Logika cen a plánu je v core.js, parametry v config.js.
 */
(function () {
  'use strict';
  const CFG = CONFIG, CORE = window.CORE;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 2) => (+n).toLocaleString('cs-CZ', { maximumFractionDigits: d });
  const hm = d => d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---------- úložiště (jen v tomto telefonu) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('c10.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('c10.' + k, JSON.stringify(v)); return true; } catch (e) { toast('Nepodařilo se uložit – je plné úložiště prohlížeče.'); return false; } },
    del(k) { try { localStorage.removeItem('c10.' + k); } catch (e) { /* nic */ } },
  };

  let toastT = null;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---------- stav ----------
  const defaultApps = Object.fromEntries(CFG.apps.map(a => [a.id, !!a.default]));
  const S = {
    view: 'map',
    aliases: store.get('aliases', {}),
    rows: null, dataAt: '', ownData: false,
    stations: [], manual: [], byId: new Map(),
    marks: store.get('marks', {}),
    manualList: store.get('manualList', []),
    apps: Object.assign({}, defaultApps, store.get('apps', {})),
    silver: store.get('silver', false),
    pt: store.get('pt', { A: null, B: null }),
    set: {
      chargeTo: store.get('chargeTo', CFG.defaults.chargeTo),
      reserve: store.get('reserve', CFG.defaults.reserve),
      minArr: store.get('minArr', CFG.defaults.minArrival),
    },
    soc: store.get('soc', CFG.defaults.soc),
    vias: store.get('vias', []),
    calib: store.get('calib', null),
    compat: 'yes', power: 'all', shown: 40,
    foodIdx: null, foodAt: '',
    sel: null, pickMode: null, map: null, cluster: null, routeLayer: null, meLayer: null,
    lastPlan: null, routeCache: {}, gps: null,
  };
  S.pt.A = S.pt.A || null; S.pt.B = S.pt.B || null;

  // Zobrazované jméno stanice: tvoje pojmenování, jinak název z registru
  function nm(s) { return (S.aliases && S.aliases[s.key]) || s.name; }
  function saveMarks() { store.set('marks', S.marks); }
  // zapamatování voleb plánovače (jíst, dálnice, km, čas jídla)
  function saveOpts() { store.set('opts', { pmw: $('pmw').checked, plunch: $('plunch').checked, plunchT: $('plunchT').value, pkm: $('pkm').value }); }
  function restoreOpts() {
    const o = store.get('opts', null); if (!o) return;
    $('pmw').checked = !!o.pmw; $('plunch').checked = !!o.plunch;
    if (o.plunchT) $('plunchT').value = o.plunchT;
    $('pkm').value = o.pkm || '';
  }
  // zpětná vazba: ověřené stanice jako JSON (bez polohy a bez e-mailu)
  function exportFeedback() {
    const overeni = Object.values(S.marks).map(m => ({
      stanice: m.name, mesto: m.city || '', adresa: m.addr || '', provozovatel: m.op || '', sit: m.net || '',
      vysledek: m.ok === '1' ? 'nabilo' : 'nenabilo', datum: m.date || '', vykon_dc_kw: m.dc || 0 }));
    if (!overeni.length) { toast('Zatím nemáš žádnou ověřenou stanici'); return; }
    const data = { typ: 'zpetna-vazba-nabijeni', vytvoreno: new Date().toISOString(), poznamka: ($('fbNote').value || '').trim(), overeni };
    download(`c10-zpetna-vazba-${todayStr()}.json`, JSON.stringify(data, null, 2), 'application/json');
  }
  function saveApps() { store.set('apps', S.apps); store.set('silver', S.silver); }
  function savePt() { store.set('pt', S.pt); }

  // ---------- data ----------
  async function loadBase() {
    const own = store.get('mpo', null);
    if (own && own.rows) { S.rows = own.rows; S.dataAt = own.at; S.ownData = true; return; }
    if (window.__C10_DATA__) { S.rows = window.__C10_DATA__.rows; S.dataAt = window.__C10_DATA__.at; S.ownData = false; return; }
    const r = await fetch('data/stations.json');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    S.rows = j.rows; S.dataAt = j.at; S.ownData = false;
  }

  function ctxFor(s) {
    return { ac: !s.dc || S.compat === 'ac', night: $('night').checked, silver: S.silver, enabled: S.apps };
  }

  function rebuild() {
    const list = CORE.mergeKnown(CORE.buildFromRows(S.rows || []), CFG.knownStations);
    const keys = new Set(list.map(s => s.key));
    for (const [k, m] of Object.entries(S.marks)) {
      if (keys.has(k) || m.x == null) continue;
      list.push({ src: 'mark', key: k, name: m.name, addr: m.addr || '', city: m.city || '', op: m.op || '', net: m.net,
        dc: m.dc || 0, ac: m.ac || 0, kw: m.dc || m.ac || 0, x: m.x, y: m.y, hours: '' });
    }
    S.byId = new Map();
    list.forEach((s, i) => {
      s.id = 'i' + i;
      const vv = CORE.verdictOf(s, S.marks);
      s.v = vv.v; s.why = vv.why;
      if (s.src === 'mark' || s.src === 'mpo' || s.src === 'known') { /* ok */ }
      S.byId.set(s.id, s);
    });
    S.stations = list;
    S.manual = S.manualList.map((m, i) => {
      const s = { src: 'manual', id: 'm' + i, name: m.n, addr: '', city: '', op: '', net: null,
        dc: +m.kw || 0, ac: 0, kw: +m.kw || 0, price: +m.p || 0, x: null, y: null, hours: '',
        v: m.ok === '1' ? 'my' : 'myno', why: null, note: m.d ? 'označeno ' + m.d : '' };
      S.byId.set(s.id, s);
      return s;
    });
  }

  function passes(s) {
    if (s.v === 'myno' && S.compat !== 'all') return false;
    if (S.compat === 'ac') return (s.ac || 0) > 0;
    if (!s.dc) return false;
    if (S.compat === 'yes' && !['ok', 'lik', 'my'].includes(s.v)) return false;
    if (S.power === 'cheap' && s.dc > 100) return false;
    if (S.power === 'ufc' && s.dc < 150) return false;
    return true;
  }

  function updateInfo() {
    const n = S.stations.filter(s => s.src === 'mpo').length;
    const d = S.stations.filter(s => s.src === 'mpo' && s.dc > 0).length;
    $('dataInfo').textContent = S.rows ? `Registr MPO k ${S.dataAt}: ${n} stanic, ${d} s DC CCS` : 'Data stanic nejsou k dispozici';
    $('dataDesc').textContent = (S.ownData ? 'Používáš vlastní nahraný soubor. ' : 'Vestavěná data. ') +
      `Stav k ${S.dataAt}, ${n} stanic (${d} rychlých DC). Až MPO vydá novější, stáhni XLSX z mpo.gov.cz (Energetika → Statistika a evidence čerpacích a dobíjecích stanic) a nahraj ho zde.`;
    $('resetData').hidden = !S.ownData;
    $('priceNote').textContent = CFG.priceValidity;
    $('verNote').textContent = 'Aplikace: ' + (CFG.version || 'v1') + '.';
  }

  // ---------- mapa ----------
  function initMap() {
    S.map = L.map('map', { zoomControl: false }).setView([49.8, 15.5], 7);
    L.control.zoom({ position: 'topleft' }).addTo(S.map);
    // updateWhenIdle + menší okraj: méně dlaždic se stahuje při tahání mapy po mobilním připojení
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap', updateWhenIdle: true, keepBuffer: 1 }).addTo(S.map);
    // chunkedLoading vypnuto: přidávání po dávkách s pauzami zdržovalo zobrazení filtru;
    // ~2000 bodů se přidá najednou rychle
    S.cluster = L.markerClusterGroup({ maxClusterRadius: 40, showCoverageOnHover: false, chunkedLoading: false });
    S.map.addLayer(S.cluster);
    S.routeLayer = L.layerGroup().addTo(S.map);
    S.map.on('click', e => {
      if (!S.pickMode) return;
      setPoint(S.pickMode, { n: 'bod na mapě', x: e.latlng.lng, y: e.latlng.lat });
      S.pickMode = null; syncPickButtons();
      showView('route');
    });
    S.map.on('moveend', () => { if (S.view === 'list' && $('inview').checked) renderList(); });
  }

  // jedna sdílená ikona pro každou barvu (dříve se vytvářela nová pro každou stanici)
  const pinIcons = {};
  function pinIcon(color) {
    if (!pinIcons[color]) pinIcons[color] = L.divIcon({ className: '', html: `<span class="pinm" style="background:${color}"></span>`, iconSize: [16, 16], iconAnchor: [8, 8] });
    return pinIcons[color];
  }

  function markerFor(s) {
    const col = s.dc ? (CFG.verdicts[s.v] || {}).color : CFG.verdicts.ac.color;
    const color = s.v === 'ac' ? CFG.verdicts.ac.color : (col || '#888');
    const m = L.marker([s.y, s.x], { icon: pinIcon(color), title: nm(s) });
    m.on('click', () => openSheet(s));
    return m;
  }

  function renderMap() {
    if (!S.map) return;
    S.cluster.clearLayers();
    const arr = [];
    for (const s of S.stations) if (s.x != null && passes(s)) arr.push(markerFor(s));
    S.cluster.addLayers(arr);
  }

  function refreshRouteLayer() {
    if (!S.map) return;
    S.routeLayer.clearLayers();
    const p = S.lastPlan;
    if (p && p.plan.segs && p.plan.segs.length) {
      const pts = [[p.plan.segs[0].a.y, p.plan.segs[0].a.x], ...p.plan.segs.map(g => [g.b.y, g.b.x])];
      L.polyline(pts, { color: '#0f1d17', weight: 5, opacity: 0.8 }).addTo(S.routeLayer);
    }
    if (S.pt.A && S.pt.A.x != null) L.marker([S.pt.A.y, S.pt.A.x], { icon: L.divIcon({ className: '', html: '<div class="abm">S</div>', iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(S.routeLayer);
    if (S.pt.B && S.pt.B.x != null) L.marker([S.pt.B.y, S.pt.B.x], { icon: L.divIcon({ className: '', html: '<div class="abm">C</div>', iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(S.routeLayer);
    if (p) p.plan.stops.forEach((t, i) => {
      const m = L.marker([t.s.y, t.s.x], { icon: L.divIcon({ className: '', html: `<div class="stopm">${i + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) });
      m.on('click', () => openSheet(t.s));
      m.addTo(S.routeLayer);
    });
  }

  function fitRoute() {
    if (!S.map) return;
    if (S.view !== 'map') { S.pendingFit = true; return; }
    S.pendingFit = false;
    const pts = [];
    if (S.lastPlan) for (const g of S.lastPlan.plan.segs) pts.push([g.a.y, g.a.x]);
    if (S.pt.A && S.pt.A.x != null) pts.push([S.pt.A.y, S.pt.A.x]);
    if (S.pt.B && S.pt.B.x != null) pts.push([S.pt.B.y, S.pt.B.x]);
    if (pts.length) S.map.fitBounds(pts, { padding: [30, 30], maxZoom: 12 });
  }

  // ---------- seznam ----------
  function renderList() {
    const from = +$('from').value || 0, to = +$('to').value || 0;
    const K = CORE.kwhFor(from, to);
    $('kwhline').textContent = `Dobiješ ${fmt(K, 1)} kWh (z ${from} na ${to} %).`;
    const origin = S.gps || S.pt.A;
    const q = $('qs').value.trim().toLowerCase();
    const inview = $('inview').checked && S.map && S.view === 'list';
    const bounds = inview ? S.map.getBounds() : null;
    let L_ = S.stations.concat(S.manual).filter(s => passes(s) &&
      (!q || [s.name, s.city, s.addr, s.op].join(' ').toLowerCase().includes(q)) &&
      (!bounds || s.x == null || bounds.contains([s.y, s.x])));
    for (const s of L_) {
      s._p = CORE.bestPrice(s, ctxFor(s));
      s._k = origin && s.x != null ? Math.round(CORE.km(origin, s)) : null;
    }
    const srt = $('srt').value;
    if (srt === 'd' && origin) L_.sort((a, b) => (a._k ?? 1e9) - (b._k ?? 1e9));
    else if (srt === 'k') L_.sort((a, b) => (a.dc || a.ac || a.kw || 0) - (b.dc || b.ac || b.kw || 0));
    else if (srt === 'j') { for (const s of L_) s._f = (foodAt(s) || []).length; L_.sort((a, b) => (b._f - a._f) || ((a._p ? a._p[1] : 99) - (b._p ? b._p[1] : 99))); }
    else L_.sort((a, b) => ((a._p ? a._p[1] : 99) - (b._p ? b._p[1] : 99)) || b.dc - a.dc);
    $('lh').textContent = bounds ? 'Stanice ve výřezu mapy' : 'Nejlevnější stanice';
    $('list').innerHTML = L_.slice(0, S.shown).map(s => {
      const p = s._p;
      const dotCol = s.dc ? (CFG.verdicts[s.v] || {}).color : CFG.verdicts.ac.color;
      const kwTxt = s.dc ? `${s.dc} kW DC` : (s.ac ? `${s.ac} kW AC` : `${s.kw} kW`);
      const cable = (!s.dc && s.acCable === 'zasuvka') ? ' · <b>🔌 vlastní kabel</b>' : '';
      const dist = s._k != null ? ` · <b>${s._k} km</b>` : '';
      const fl = foodAt(s);
      const foodTxt = fl ? ` · 🍽 ${fl.length} do 300 m` : '';
      return `<button class="row" data-id="${s.id}">
        <span><span class="t"><i class="dot" style="background:${dotCol}"></i><span>${esc(nm(s))}</span></span>
        <span class="s">${esc([s.addr, s.city].filter(Boolean).join(', '))} · ${kwTxt}${cable}${dist}${foodTxt}</span></span>
        <span class="p">${p ? fmt(Math.round(p[1] * K)) + ' Kč' : '?'}<small>${p ? fmt(p[1]) + ' Kč/kWh · ' + esc(p[0]) : 'cena neznámá'}</small></span>
      </button>`;
    }).join('') || '<p class="mut">Nic nenalezeno. Zkus jiné filtry nebo vypni „jen ve výřezu mapy“.</p>';
    $('more').hidden = L_.length <= S.shown;
  }

  // ---------- detail (spodní karta) ----------
  // Co je v okolí stanice (do 300 m) – z data/food.json
  // krátký štítek v plánu: kolik jídla je do 300 m a dvě nejbližší místa
  function foodChip(s) {
    if (s.x == null || !S.foodIdx) return '';
    const fl = foodAt(s);
    if (!fl || !fl.length) return '<span class="fchip none">🍽 nic do 300 m</span>';
    const names = fl.filter(f => f.name).slice(0, 2).map(f => esc(f.name)).join(', ');
    return `<span class="fchip">🍽 ${fl.length} do 300 m${names ? ': ' + names : ''}</span>`;
  }
  function foodHtml(s) {
    if (s.x == null) return '';
    const fl = foodAt(s);
    if (fl === null) return '<div class="verdict small">Seznam restaurací ještě není nahraný (spusť scripts/food_to_json.py).</div>';
    if (!fl.length) return '<div class="verdict small">V okolí do 300 m nic z jídla není podle OpenStreetMap.</div>';
    const kindCz = k => ({ restaurant: 'restaurace', cafe: 'kavárna', fast_food: 'rychlé občerstvení' })[k] || k;
    const rows = fl.slice(0, 8).map(f => `<li>${esc(f.name || '(bez názvu)')} <span class="mut">· ${kindCz(f.kind)} · ${f.m} m</span></li>`).join('');
    return `<div class="verdict"><b>V okolí do 300 m (${fl.length}):</b><ul class="lunchlist">${rows}</ul></div>`;
  }

  function openSheet(s) {
    if (!s) return;
    S.sel = s;
    const ctx = ctxFor(s);
    const offers = CORE.offersFor(s, ctx);
    const best = offers[0];
    const from = +$('from').value || 0, to = +$('to').value || 0;
    const K = CORE.kwhFor(from, to);
    const vt = CFG.verdicts[s.v] || { label: 'Neznámé', color: '#888' };
    const q = s.x != null ? `${s.y},${s.x}` : encodeURIComponent(`${s.name} ${s.city || ''}`);
    const mark = S.marks[s.key];
    $('sheetBody').innerHTML = `
      <h3 id="sheetTitle">${esc(nm(s))}</h3>
      ${nm(s) !== s.name ? `<div class="mut small">${esc(s.name)}</div>` : ''}
      <div style="color:${vt.color};font-weight:700;margin-bottom:4px">${esc(vt.label)}</div>
      <dl class="kv">
        ${s.op ? `<dt>Provozovatel</dt><dd>${esc(s.op)}</dd>` : ''}
        <dt>Místo</dt><dd>${esc([s.addr, s.city].filter(Boolean).join(', ') || '–')}</dd>
        <dt>Výkon</dt><dd>${s.dc ? `DC ${s.dc} kW` : ''}${s.dc && s.ac ? ' · ' : ''}${s.ac ? `AC ${s.ac} kW <span class="mut">(auto bere max. 11 kW)</span>` : ''}${!s.dc && !s.ac && s.kw ? `${s.kw} kW` : ''}</dd>
        ${s.dc ? '<dt>Kabel</dt><dd>DC: kabel CCS je u stojanu</dd>' : ''}
        ${s.ac ? `<dt>AC kabel</dt><dd>${s.acCable === 'zasuvka' ? '<b>jen zásuvka – vezmi si vlastní kabel Typ 2</b>' : 'kabel Typ 2 je u stojanu'}</dd>` : ''}
        ${s.hours ? `<dt>Otevřeno</dt><dd>${esc(s.hours)}</dd>` : ''}
        ${s.hw ? `<dt>Stojan</dt><dd>${esc(s.hw)}</dd>` : ''}
        <dt>Cena</dt><dd>${best ? `<b class="nw">${fmt(best[1])} Kč/kWh</b> <span class="mut">· ${esc(best[0])}</span>` : 'neznámá pro tvoje aplikace – viz aplikace provozovatele'}
          ${offers.length > 1 ? `<br><span class="mut">${offers.slice(1).map(o => esc(o[0]) + ' ' + fmt(o[1])).join(' · ')}</span>` : ''}</dd>
        ${best ? `<dt>Nabití</dt><dd class="nw">${fmt(Math.round(best[1] * K))} Kč za ${fmt(Math.round(K))} kWh (${from} → ${to} %)</dd>` : ''}
        ${s.note ? `<dt>Pozn.</dt><dd>${esc(s.note)}</dd>` : ''}
      </dl>
      ${s.why ? `<div class="verdict">${esc(s.why)}</div>` : ''}
      ${s.src !== 'manual' ? `<div class="acts"><input id="aliasIn" placeholder="Tvoje jméno, např. Tábor – Penny" value="${esc(S.aliases[s.key] || '')}" style="flex:1 1 200px"><button class="btn o" data-alias="1">Uložit jméno</button></div>` : ''}
      <div class="acts">
        ${s.x != null ? `<button class="btn m" data-send="1">Zkopírovat pro Leapmotor</button><a class="btn m" href="https://mapy.cz/zakladni?q=${q}" target="_blank" rel="noopener">Mapy.cz</a>
        <a class="btn m" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">Google Mapy</a>` : ''}
      </div>
      ${s.src !== 'manual' && s.x != null ? `<div class="acts">
        <button class="btn o" data-mark="1">Nabilo ✓</button>
        <button class="btn o" data-mark="0">Nenabilo</button>
        ${mark ? '<button class="btn o" data-mark="x">Zrušit moje označení</button>' : ''}
      </div>` : ''}
      ${foodHtml(s)}
      <p class="mut small">Ceny a stav jsou odhad. Cenu vždy potvrdí aplikace provozovatele.</p>`;
    $('sheet').hidden = false;
  }
  function closeSheet() { $('sheet').hidden = true; S.sel = null; }

  function markSelected(act) {
    const s = S.sel; if (!s) return;
    if (act === 'x') {
      delete S.marks[s.key];
    } else {
      const best = CORE.bestPrice(s, ctxFor(s));
      S.marks[s.key] = { ok: act, name: s.name, addr: s.addr || '', city: s.city || '', op: s.op || '', net: s.net,
        x: s.x, y: s.y, dc: s.dc || 0, ac: s.ac || 0, price: best ? best[1] : null, date: new Date().toLocaleDateString('cs-CZ') };
    }
    saveMarks(); rebuild();
    const again = S.stations.find(x => x.key === s.key);
    renderAll();
    if (again) openSheet(again); else closeSheet();
    toast(act === 'x' ? 'Označení zrušeno' : (act === '1' ? 'Uloženo: stanice nabíjí' : 'Uloženo: stanice nenabila'));
  }

  // ---------- plánovač ----------
  function setPoint(which, p) {
    p.label = p.n === 'bod na mapě' ? `bod na mapě (${p.y.toFixed(3)}, ${p.x.toFixed(3)})` : p.n;
    S.pt[which] = p; $(which === 'A' ? 'pA' : 'pB').value = p.label;
    savePt(); S.lastPlan = null; $('plres').innerHTML = ''; refreshRouteLayer(); updateCons();
  }
  function syncPickButtons() {
    $('pickA').setAttribute('aria-pressed', S.pickMode === 'A');
    $('pickB').setAttribute('aria-pressed', S.pickMode === 'B');
  }

  function geocodeLocal(q) {
    const t = CORE.findTown(q, CFG.towns.map(([n, x, y]) => ({ n, x, y })));
    return t ? { n: t.n, label: t.n, x: t.x, y: t.y } : null;
  }
  async function geocode(q) {
    const t = geocodeLocal(q);
    if (t) return t;
    const r = await fetch(`${CFG.route.nominatimUrl}?format=json&countrycodes=cz&limit=1&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'cs' } });
    if (!r.ok) throw new Error('geocode');
    const j = await r.json();
    if (!j.length) return null;
    return { n: q, label: q, x: +j[0].lon, y: +j[0].lat };
  }

  function locate() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('nogeo'));
      navigator.geolocation.getCurrentPosition(
        p => { S.gps = { n: 'Moje poloha', label: 'Moje poloha', x: p.coords.longitude, y: p.coords.latitude }; res(S.gps); },
        () => rej(new Error('denied')),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    });
  }

  async function resolvePoint(which) {
    const v = $(which === 'A' ? 'pA' : 'pB').value.trim();
    if (!v) return null;
    if (S.pt[which] && S.pt[which].label === v) return S.pt[which];
    const p = await geocode(v);
    if (p) setPoint(which, p);
    return p;
  }

  async function fetchRoute(pts) {
    const key = pts.map(p => `${p.x.toFixed(5)},${p.y.toFixed(5)}`).join(';');
    if (S.routeCache[key]) return S.routeCache[key];
    // zkusí každý server z configu; při chybě pokračuje na další
    let j = null, lastErr = null;
    for (const base of CFG.route.osrmUrls) {
      try {
        const r = await fetch(`${base}${key}?overview=full&geometries=geojson&steps=true&annotations=false`);
        if (!r.ok) { lastErr = 'HTTP ' + r.status; continue; }
        const data = await r.json();
        if (data.code === 'Ok' && data.routes && data.routes.length) { j = data; break; }
        lastErr = 'kód ' + data.code;
      } catch (e) { lastErr = 'síť: ' + (e.message || 'chyba'); }
    }
    if (!j) throw new Error(lastErr || 'noroute');
    const rt = j.routes[0];
    const segs = [];
    for (const leg of rt.legs) for (const st of leg.steps) {
      const c = st.geometry.coordinates;
      if (!c || c.length < 2) continue;
      const mw = /^(D|E)\s?\d/i.test(st.ref || '') || (st.intersections || []).some(i => (i.classes || []).includes('motorway'));
      const pts = c.map(([x, y]) => ({ x, y }));
      const lens = [];
      let tot = 0;
      for (let i = 1; i < pts.length; i++) { const d = CORE.km(pts[i - 1], pts[i]); lens.push(d); tot += d; }
      const hStep = (st.duration || 0) / 3600;
      for (let i = 1; i < pts.length; i++) {
        const d = lens[i - 1];
        segs.push({ a: pts[i - 1], b: pts[i], d, mw, h: tot > 0 ? hStep * d / tot : 0 });
      }
    }
    const out = { segs, km: rt.distance / 1000 };
    S.routeCache[key] = out;
    return out;
  }

  function fallbackSegments(A, B) {
    const n = 40, segs = [];
    for (let i = 0; i < n; i++) {
      const p = { x: A.x + (B.x - A.x) * i / n, y: A.y + (B.y - A.y) * i / n };
      const q = { x: A.x + (B.x - A.x) * (i + 1) / n, y: A.y + (B.y - A.y) * (i + 1) / n };
      const d = CORE.km(p, q);
      segs.push({ a: p, b: q, d, mw: false, h: d / CFG.route.avgSpeedKmh });
    }
    return segs;
  }

  // ---------- našeptávač adres (pole Odkud a Kam) ----------
  function attachSuggest(id) {
    const inp = $(id), which = id === 'pA' ? 'A' : 'B';
    const box = document.createElement('div');
    box.className = 'sugg';
    box.hidden = true;
    inp.parentElement.after(box);
    // mousedown nesmí vzít fokus z pole dřív, než se stihne ťuknutí na návrh
    box.addEventListener('mousedown', e => e.preventDefault());
    let timer = null, seq = 0;
    inp.addEventListener('input', () => {
      clearTimeout(timer);
      const q = inp.value.trim();
      if (q.length < 3) { box.hidden = true; return; }
      timer = setTimeout(async () => {
        const mine = ++seq;
        try {
          const r = await fetch(`${CFG.route.nominatimUrl}?format=json&countrycodes=cz&limit=5&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'cs' } });
          const arr = await r.json();
          if (mine !== seq) return;
          if (!arr.length) { box.hidden = true; return; }
          box.innerHTML = arr.map((x, i) => `<button type="button" class="sug" data-i="${i}">${esc(x.display_name)}</button>`).join('');
          box.hidden = false;
          box.querySelectorAll('.sug').forEach(btn => btn.onclick = () => {
            const x = arr[+btn.dataset.i];
            const parts = x.display_name.split(',').map(s => s.trim());
            setPoint(which, { n: parts.slice(0, 2).join(', '), x: +x.lon, y: +x.lat });
            box.hidden = true;
          });
        } catch (e) { box.hidden = true; }
      }, 700);
    });
    inp.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 200));
  }

  // ---------- dnešní spotřeba (kalibrace) ----------
  const CALIB_DAYS = 3;
  function activeBase() {
    const c = S.calib;
    if (c && c.base > 0 && (Date.now() - c.at) < CALIB_DAYS * 864e5) return c.base;
    const l = learnedBase(S.weather ? S.weather.temp : null);
    return l ? l.base : 0;
  }

  // ---------- historie jízd a učení spotřeby ----------
  // průměr z uložených jízd (vážený délkou); při známé teplotě bere jízdy ve stejné teplotní skupině (pod / nad 10 °C)
  function learnedBase(temp) {
    const all = store.get('history', []).filter(r => r.base > 0 && r.km >= 20);
    if (!all.length) return null;
    let recs = all;
    if (temp != null) {
      const same = all.filter(r => r.temp != null && ((r.temp < 10) === (temp < 10)));
      if (same.length) recs = same;
    }
    const km = recs.reduce((s, r) => s + r.km, 0);
    const base = recs.reduce((s, r) => s + r.base * r.km, 0) / km;
    return { base: +base.toFixed(2), n: recs.length };
  }

  async function fetchWeather(p) {
    try {
      const d = $('pd').value || todayStr();
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.y}&longitude=${p.x}&hourly=temperature_2m&start_date=${d}&end_date=${d}&timezone=auto`;
      const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) return null;
      const j = await r.json();
      const hour = +(($('pt').value || '12:00').split(':')[0]);
      const v = j.hourly && j.hourly.temperature_2m ? j.hourly.temperature_2m[hour] : null;
      return v == null ? null : { temp: Math.round(v) };
    } catch (e) { return null; }
  }

  function weatherLine() {
    return S.weather ? `<p class="mut small">Počasí na startu: ${S.weather.temp} °C (Open-Meteo)</p>` : '';
  }

  // záznam jízdy na konci: procenta na konci a km (ušetří ruční počítání)
  function finishTripRecord(t) {
    const cap = CFG.car.batteryKwh;
    const endStr = prompt('Kolik % baterie máš na konci cesty?', '20');
    if (endStr === null) return;
    const endSoc = Math.max(0, Math.min(100, Math.round(+endStr)));
    const kmStr = prompt('Kolik km jsi ujel celkem?', String(Math.round(t.km || 0)));
    if (kmStr === null) return;
    const km = +kmStr; if (!(km >= 1)) return;
    const mwStr = prompt('Z toho po dálnici (km, nebo 0)', '0');
    const kmMw = Math.min(km, Math.max(0, +mwStr || 0));
    const charged = t.stops.reduce((s, x) => s + (x.kwh || 0), 0);
    const startSoc = t.startSoc != null ? t.startSoc : 80;
    const used = (startSoc / 100) * cap + charged - (endSoc / 100) * cap;
    if (!(used > 0)) { toast('Spotřeba vyšla nereálně (chybí kWh nebo %). Jízda se neuložila do historie.'); return; }
    const place = p => (p && (p.label || p.n)) || '';
    const rec = {
      date: new Date(t.depart).toLocaleDateString('cs-CZ'), from: place(t.A), to: place(t.B), kind: t.kind,
      km, kmMw, startSoc, endSoc, charged: +charged.toFixed(1), kwh: +used.toFixed(1),
      per100: +(used * 100 / km).toFixed(1), base: +CORE.calibrateBase(used, km - kmMw, kmMw).toFixed(2),
      temp: t.temp != null ? t.temp : null, stops: t.stops.length,
    };
    store.set('history', [rec, ...store.get('history', [])].slice(0, 200));
  }

  function renderHistory() {
    const box = $('histBox'); if (!box) return;
    const recs = store.get('history', []);
    const l = learnedBase(null);
    const summary = l
      ? `<p class="small">Podle ${recs.length} jízd jsem spočítal průměr <b>${fmt(l.base, 1)} kWh/100 km</b> (zahrnuje dálnici). Používám ho místo výchozího odhadu, dokud nezadáš novou kalibraci.</p>`
      : '<p class="mut small">Zatím žádná jízda. Po konci cesty (tlačítko „Jsem v cíli“) se zeptám na baterii a km a jízda se sem uloží.</p>';
    const rows = recs.map((r, i) => `
      <div class="hrow">
        <div><b>${esc(r.date)}</b> · ${esc(r.from)} → ${esc(r.to)}</div>
        <div class="small mut">${fmt(r.km, 0)} km${r.kmMw ? ` (z toho ${fmt(r.kmMw, 0)} dálnice)` : ''} · ${fmt(r.per100, 1)} kWh/100 km · baterie ${r.startSoc} → ${r.endSoc} %${r.charged ? ` · dobito ${fmt(r.charged, 1)} kWh` : ''}${r.temp != null ? ` · ${r.temp} °C` : ''}</div>
        <button class="dsmall" data-hdel="${i}" type="button">Smazat</button>
      </div>`).join('');
    box.innerHTML = `<h3>Historie jízd</h3>${summary}${rows}`;
    box.querySelectorAll('[data-hdel]').forEach(btn => btn.onclick = () => {
      const all = store.get('history', []); all.splice(+btn.dataset.hdel, 1); store.set('history', all); renderHistory();
    });
  }

  function renderCalib() {
    const c = S.calib, el = $('cInfo');
    if (!c) { el.textContent = 'Zatím nezadáno. Výchozí hodnota je zima 20 nebo léto 16 kWh/100 km.'; return; }
    const d = new Date(c.at).toLocaleDateString('cs-CZ');
    if (activeBase()) el.innerHTML = `Používám <b>${fmt(c.base, 1)} kWh/100 km</b> (dálnice ${fmt(c.base * CFG.consumption.motorwayFactor, 1)}) podle jízdy z ${d}.`;
    else el.innerHTML = `Jízda z ${d} je starší než ${CALIB_DAYS} dny, používá se výchozí hodnota.`;
  }

  function saveCalib() {
    const kwh = +$('cKwh').value, r = +$('cR').value || 0, m = +$('cM').value || 0;
    const base = CORE.calibrateBase(kwh, r, m);
    if (!base) { toast('Zadej spotřebu a aspoň jeden úsek s km'); return; }
    S.calib = { kwh, r, m, base, at: Date.now() };
    store.set('calib', S.calib);
    renderCalib(); updateCons();
    toast(`Spotřeba ${fmt(base, 1)} kWh/100 km`);
  }

  function clearCalib() {
    S.calib = null; store.del('calib');
    $('cKwh').value = ''; $('cR').value = ''; $('cM').value = '';
    renderCalib(); updateCons();
  }

  // ---------- zastávky po cestě ----------
  function renderVias() {
    const box = $('vias');
    box.innerHTML = S.vias.map((v, i) => `
      <div class="via-row stop mid">
        <span class="dot mid" aria-hidden="true"></span>
        <span class="grip" data-grip="${i}" aria-label="Přetáhni pro změnu pořadí" title="Přetáhni">⠿</span>
        <input list="towns" data-vi="${i}" value="${esc(v)}" placeholder="Obec, např. Havlíčkův Brod" autocomplete="off">
        <button class="del" type="button" data-vdel="${i}" aria-label="Odebrat zastávku">✕</button></div>`).join('');
    box.querySelectorAll('[data-vi]').forEach(inp => inp.addEventListener('change', () => { S.vias[+inp.dataset.vi] = inp.value.trim(); store.set('vias', S.vias); }));
    box.querySelectorAll('[data-vdel]').forEach(btn => btn.onclick = () => { syncVias(); S.vias.splice(+btn.dataset.vdel, 1); store.set('vias', S.vias); renderVias(); });
    box.querySelectorAll('[data-grip]').forEach(g => g.addEventListener('pointerdown', e => startViaDrag(e, +g.dataset.grip)));
  }
  // přetažení zastávky prstem/myší: řádek jde za ukazatelem, ostatní se odsunou
  function startViaDrag(e, i) {
    e.preventDefault();
    syncVias();
    const rows = [...$('vias').querySelectorAll('.via-row')];
    const row = rows[i];
    const step = row.getBoundingClientRect().height + 6; // výška řádku + mezera
    const startY = e.clientY;
    let target = i;
    row.classList.add('dragging');
    const move = ev => {
      const dy = ev.clientY - startY;
      row.style.transform = `translateY(${dy}px)`;
      const t = Math.max(0, Math.min(S.vias.length - 1, i + Math.round(dy / step)));
      if (t === target) return;
      target = t;
      rows.forEach((r, k) => {
        if (k === i) return;
        let off = 0;
        if (i < t && k > i && k <= t) off = -step;
        if (i > t && k < i && k >= t) off = step;
        r.style.transform = off ? `translateY(${off}px)` : '';
      });
    };
    const up = () => {
      // zruš zaměření pole ještě před přeskládáním, aby se 'change' nevyvolal se starým číslem řádku
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (target !== i) { const [x] = S.vias.splice(i, 1); S.vias.splice(target, 0, x); store.set('vias', S.vias); }
      renderVias();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  // přečte, co je napsané v polích, než se pořadí přeskládá
  function syncVias() {
    document.querySelectorAll('#vias [data-vi]').forEach(inp => { S.vias[+inp.dataset.vi] = inp.value.trim(); });
  }

  function addVia() {
    S.vias.push('');
    renderVias();
    const inputs = $('vias').querySelectorAll('[data-vi]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  }

  // ---------- zapamatovaný stav baterie (kolik % a kde) ----------
  function renderSocMem() {
    const m = store.get('memSoc', null);
    const el = $('socMem');
    if (!m) { el.textContent = 'Zatím nemáš zapamatovaný stav. Až budeš někde stát, ulož tady aktuální hodnotu.'; return; }
    const hrs = (Date.now() - m.at) / 3600000;
    const when = new Date(m.at);
    const hm = when.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
    const dt = when.toLocaleDateString('cs-CZ');
    const age = hrs < 1 ? 'před chvílí' : hrs < 24 ? `před ${Math.round(hrs)} h` : 'dříve';
    el.innerHTML = `Zapamatováno: <b>${m.soc} %</b> · ${dt} ${hm} · ${esc(m.place)} (${age})` +
      (hrs > 3 ? ' <span class="warn">Stav je starý, ulož aktuální.</span>' : '');
  }

  function saveSocMem() {
    const soc = +$('soc').value;
    const place = $('pA').value.trim() || 'moje poloha';
    store.set('memSoc', { soc, at: Date.now(), place });
    renderSocMem();
    toast(`Uloženo: ${soc} %`);
  }

  function updateCons() {
    const soc = +$('soc').value;
    $('socv').textContent = soc + ' %';
    const d = $('pd').value ? new Date($('pd').value + 'T12:00') : new Date();
    const w = CORE.isWinter(d);
    const cal = activeBase();
    const c = cal ? +cal.toFixed(1) : (w ? CFG.consumption.winter : CFG.consumption.summer);
    const rng = Math.max(0, Math.round((soc - (+$('pres').value)) / 100 * CFG.car.batteryKwh / (c / 100)));
    $('cons').innerHTML = `Spotřeba <b>${c} kWh/100 km</b> <span class="mut">(${cal ? 'podle tvé jízdy' : (w ? 'zima, listopad–únor' : 'léto')}${$('pmw').checked ? `; dálnice ${fmt(c * CFG.consumption.motorwayFactor, 1)}` : ''})</span> · dojezd s rezervou <b>${rng} km</b>`;
    S.soc = soc; store.set('soc', soc);
  }

  async function doPlan() {
    const out = $('plres');
    out.innerHTML = '<p class="mut">Počítám trasu…</p>';
    try {
      let A = await resolvePoint('A');
      if (!A) {
        try { A = await locate(); setPoint('A', A); } catch (e) { A = null; }
      }
      const B = await resolvePoint('B');
      const vias = [];
      for (const v of S.vias.map(s => s.trim()).filter(Boolean)) {
        const p = await geocode(v);
        if (!p) { out.innerHTML = `<p class="warn">Zastávku „${esc(v)}“ nenašel. Zkus jiný název obce.</p>`; return; }
        vias.push(p);
      }
      if (!A || !B) { out.innerHTML = '<p class="warn">Zadej start i cíl. Start můžeš nechat prázdný – použije se tvoje poloha (povol ji v prohlížeči).</p>'; return; }
      S.pt.A = A; S.pt.B = B; savePt();
      S.weather = await fetchWeather(A);

      let route = null, warn = '';
      const pts = [A, ...vias, B];
      try { route = await fetchRoute(pts); } catch (e) {
        warn = `Trasu se nepodařilo načíst z routovací služby (${e.message}). Počítám přímou čarou × 1,25. Pro přesnější výsledek zadej délku v poli „Délka trasy km“.`;
      }
      const userKm = +$('pkm').value || 0;
      let straight = 0, fbSegs = [];
      for (let i = 0; i < pts.length - 1; i++) { straight += CORE.km(pts[i], pts[i + 1]); fbSegs = fbSegs.concat(fallbackSegments(pts[i], pts[i + 1])); }
      const segments = route ? route.segs : fbSegs;
      const totalKm = userKm || (route ? 0 : Math.round(straight * CFG.route.fallbackRoadFactor));
      const depart = new Date(`${$('pd').value || todayStr()}T${$('pt').value || '08:00'}`);
      const cmp = CORE.comparePlans({
        segments, totalKm, startSoc: +$('soc').value, chargeTo: +$('pto').value, reserve: +$('pres').value, baseOverride: activeBase(),
        minArr: S.set.minArr, stations: S.stations, depart, winter: CORE.isWinter(depart), silver: S.silver,
        enabled: S.apps, motorwayOn: $('pmw').checked,
      });
      S.lastCmp = { cmp, A, B, depart, warn };
      setShowKind(S.showKind || 'cheap');
      out.innerHTML = weatherLine() + renderCompare();
      if ($('plunch').checked) fillLunch(S.lastCmp);
    } catch (e) {
      out.innerHTML = `<p class="no">Něco se nepovedlo: ${esc(e.message || e)}</p>`;
    }
  }

  const dur = min => { const m = Math.round(min); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
  const gmapsRoute = (A, B, stops) => {
    const wp = stops.map(t => `${t.s.y},${t.s.x}`).join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${A.y},${A.x}&destination=${B.y},${B.x}&travelmode=driving${wp ? '&waypoints=' + encodeURIComponent(wp) : ''}`;
  };

  // odkaz do Google Map: start, všechny nabíjecí zastávky v pořadí, cíl
  function gmapsUrl(plan, L) {
    const pt = p => `${(+p.y).toFixed(5)},${(+p.x).toFixed(5)}`;
    const wp = plan.stops.map(t => pt(t.s));
    const q = new URLSearchParams({ api: '1', origin: pt(L.A), destination: pt(L.B), travelmode: 'driving' });
    if (wp.length) q.set('waypoints', wp.join('|'));
    return 'https://www.google.com/maps/dir/?' + q.toString();
  }

  function planCard(plan, kind, L) {
    const label = kind === 'fast' ? '⚡ Nejrychleji' : kind === 'mid' ? '⚖️ Zlatý střed' : '💰 Nejlevněji';
    const total = plan.tcum * 60 + plan.totalMin;
    const arrive = new Date(L.depart.getTime() + total * 60000);
    const stopsHtml = plan.stops.map((t, i) => {
      const price = t.price == null ? '?' : fmt(Math.round(t.price * t.kwh)) + ' Kč';
      // co je to za stanice a jak daleko je od cíle
      const toB = Math.round(CORE.km(t.s, L.B));
      const left = Math.round(plan.km - t.d);
      const where = [t.s.addr, t.s.city].filter(Boolean).map(esc).join(', ');
      const adv = toB <= 5 ? 'Stanice je u cíle. Nabij tady naplno a vyřiď si, co potřebuješ.'
        : left <= 40 ? 'Poslední nabíjení před cílem. Nabij víc (do 80–90 %) a využij čas na schůzku nebo nákup.'
        : t.min >= 25 ? `Nabíjení trvá ${dur(t.min)}. Dobrá chvíle na kávu, jídlo nebo krátké vyřízení.`
        : 'Krátké dobití po cestě. Pokračuj dál.';
      return `<li data-n="${i + 1}"><b>${esc(nm(t.s))}</b> <span class="mut">${Math.round(t.d)} km · ${t.s.dc} kW</span><br>
        ${where ? `<span class="mut small">${where}${t.s.op ? ' · ' + esc(t.s.op) : ''}</span><br>` : ''}
        ${foodChip(t.s)}
        v ${hm(t.when)} · ${Math.round(t.arr)} % → ${Math.round(t.tgt)} % · ${dur(t.min)} · <b>${price}</b>
        <div class="small mut">do cíle ${toB} km vzdušně · ${left} km po trase</div>
        <div class="small">${adv}</div>
        <button class="del" data-stop="${t.s.id}" style="min-height:32px">detail</button></li>`;
    }).join('');
    return `<div class="card">
      <p class="kind">${label}</p>
      <p class="bigline"><b>${fmt(Math.round(plan.totalCost))} Kč</b> za nabíjení · <b>${dur(total)}</b> celkem</p>
      <p class="pstats"><span><b>${Math.round(plan.km)}</b> km</span><span><b>${plan.stops.length}</b> ${plan.stops.length === 1 ? 'nabíjecí zastávka' : plan.stops.length < 5 && plan.stops.length ? 'nabíjecí zastávky' : 'nabíjecích zastávek'}</span><span>nabíjení <b>${dur(plan.totalMin)}</b></span></p>
      <p class="mut small">${plan.stops.length} ${plan.stops.length === 1 ? 'zastávka' : plan.stops.length < 5 && plan.stops.length ? 'zastávky' : 'zastávek'} · dojedeš cca ${hm(arrive)} s ${Math.round(plan.finish)} %${plan.unknownPrice ? ' · některá cena neznámá' : ''}</p>
      ${plan.fail ? `<p class="no">${esc(plan.fail)}</p>` : ''}
      <ol class="tl">${stopsHtml || '<li data-n="✓">Dojedeš bez nabíjení.</li>'}</ol>
      <button class="btn o" type="button" data-cpyroute="${kind}">📋 Zkopírovat trasu pro auto</button>
      <a class="btn o" href="${gmapsUrl(plan, L)}" target="_blank" rel="noopener">🗺 Otevřít v Google Mapách</a>
      <div class="acts">
        <button class="btn m" data-trip="${kind}">Jedu tudy</button>
        <button class="btn o" data-show="${kind}">Na mapě</button>
        <a class="btn o" href="${gmapsRoute(L.A, L.B, plan.stops)}" target="_blank" rel="noopener">Google Mapy</a>
        <button class="btn o" data-gpx="${kind}">GPX pro auto</button>
      </div>
    </div>`;
  }

  // Tipy na oběd: u trasy v čase kolem 12:00 hledám DC stanice od 50 kW a zjistím, jestli jsou u restaurace
  const FOOD_RADIUS_M = 300;
  // Čas jídla zadaný v plánovači (výchozí 12:00), vždy po odjezdu
  function mealTime(L) {
    const [hh, mm] = ($('plunchT').value || '12:00').split(':').map(Number);
    const t = new Date(L.depart); t.setHours(hh || 0, mm || 0, 0, 0);
    if (t < L.depart) t.setDate(t.getDate() + 1);
    return t;
  }

  function lunchPoint(L) {
    const plan = L.cmp.cheap;
    const lunch = mealTime(L);
    const hoursIn = (lunch - L.depart) / 3600000;
    const segs = plan.segs || [];
    // čas na úseku = jízda + nabíjení na zastávkách, které jsou před ním
    const timeAt = g => g.t0 + plan.stops.filter(t => t.d <= g.c0).reduce((acc, t) => acc + t.min / 60, 0);
    const totalH = plan.tcum + plan.totalMin / 60;
    if (!segs.length || hoursIn > totalH) return { msg: 'V tuhle dobu nejsi na trase (trasa končí dřív).' };
    const seg = segs.find(g => timeAt(g) + g.h >= hoursIn) || segs[segs.length - 1];
    return { lunch, at: seg.a };
  }

  // ---------- jídlo v okolí stanic (data/food.json, stahuje scripts/food_to_json.py) ----------
  const FOOD_CELL = 0.005; // stupně, zhruba 400–550 m
  function buildFoodIndex(rows) {
    const idx = new Map();
    for (const r of rows) {
      const k = Math.floor(r[1] / FOOD_CELL) + ',' + Math.floor(r[0] / FOOD_CELL);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(r);
    }
    return idx;
  }
  async function loadFood() {
    if (window.__C10_FOOD__) return window.__C10_FOOD__;
    try { const r = await fetch('data/food.json'); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
  }
  // Místa do FOOD_RADIUS_M od bodu, nejbližší první (null = seznam není nahraný)
  function foodAt(pt) {
    if (!S.foodIdx || pt == null || pt.x == null) return null;
    const cy = Math.floor(pt.y / FOOD_CELL), cx = Math.floor(pt.x / FOOD_CELL);
    const out = [];
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      for (const r of S.foodIdx.get((cy + dy) + ',' + (cx + dx)) || []) {
        const m = CORE.km(pt, { x: r[0], y: r[1] }) * 1000;
        if (m <= FOOD_RADIUS_M) out.push({ name: r[2], kind: r[3], m: Math.round(m) });
      }
    }
    return out.sort((x, y) => x.m - y.m);
  }

  // Stanice s DC od 50 kW do maxKm od bodu; u jídla nahoře
  function pickStations(at, maxKm, n) {
    return S.stations
      .filter(s => s.x != null && s.dc >= 50 && s.v !== 'bad' && s.v !== 'myno')
      .map(s => ({ s, d: CORE.km(at, s) }))
      .filter(o => o.d <= maxKm)
      .sort((x, y) => x.d - y.d)
      .slice(0, 15)
      .map(o => {
        const near = foodAt(o.s);
        const dm = near ? (near.length ? near[0].m : 1e9) : Infinity;
        return { ...o, dm, bp: CORE.bestPrice(o.s, ctxFor(o.s)) };
      })
      .sort((x, y) => ((x.dm <= FOOD_RADIUS_M ? 0 : 1) - (y.dm <= FOOD_RADIUS_M ? 0 : 1)) || x.d - y.d)
      .slice(0, n);
  }

  function stationItems(rows) {
    return rows.map(o => {
      const food = o.dm <= FOOD_RADIUS_M ? `<b>🍽 restaurace ${Math.round(o.dm)} m</b>`
        : (o.dm < Infinity ? `bez restaurace do ${FOOD_RADIUS_M} m` : 'restaurace neznámé');
      const price = o.bp ? `${fmt(o.bp[1], 1)} Kč/kWh · ${esc(o.bp[0])}` : 'cena neznámá';
      return `<li><b>${esc(nm(o.s))}</b> <span class="mut">${esc(o.s.city || '')} · ${o.s.dc} kW DC · ${Math.round(o.d)} km ${o.d < 1 ? '' : 'od trasy/cíle'}</span><br>
        <span class="small">${food} · ${price}${o.s.v === 'no' ? ' · <span class="warn">spíš ne, ověř štítek</span>' : ''}</span></li>`;
    }).join('');
  }

  // Doplní nabídku do bloku #lunchBox: stanice na cestě v zadaný čas a stanice u cíle
  async function fillLunch(L) {
    const box = $('lunchBox');
    if (!box) return;
    const pt = lunchPoint(L);
    const hm2 = d => d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
    let html = '';
    if (pt.msg) html += `<p class="mut small">${esc(pt.msg)}</p>`;
    else {
      const rows = pickStations(pt.at, 30, 3);
      html += rows.length
        ? `<b>Na cestě kolem ${hm2(pt.lunch)}:</b><ul class="lunchlist">${stationItems(rows)}</ul>`
        : '<p class="warn">Na trase kolem tohoto času nemám DC stanici od 50 kW do 30 km.</p>';
    }
    const dest = pickStations(L.B, 5, 2);
    if (dest.length) html += `<b>U cíle (do 5 km):</b><ul class="lunchlist">${stationItems(dest)}</ul>`;
    const note = S.foodIdx ? '' : 'Seznam restaurací ještě není nahraný (spusť scripts/food_to_json.py).';
    box.innerHTML = `<div class="cmp">${html}${note ? `<p class="warn small">${esc(note)}</p>` : ''}
      <p class="mut small">Pomalé nabíjení = DC od 50 kW. Restaurace z OpenStreetMap, otevírací dobu ověř na mapě.</p></div>`;
  }

  function renderCompare() {
    const L = S.lastCmp, c = L.cmp;
    const t = c.timeSavedMin, e = c.extraCost;
    const timeTxt = t >= 0 ? `rychlejší o <b>${t} min</b>` : `pomalejší o ${-t} min`;
    const costTxt = e >= 0 ? `dražší o <b>${e} Kč</b>` : `levnější o ${-e} Kč`;
    const advice = Math.abs(t) <= 3 ? 'Čas je skoro stejný – jeď nejlevněji.'
      : (t > 0 && e / t > 15 ? `Každá ušetřená minuta stojí cca ${Math.round(e / t)} Kč.` : '');
    return `${L.warn ? `<p class="warn">${esc(L.warn)}</p>` : ''}
      <p class="mut" style="margin:4px 2px">Z <b>${esc(L.A.label || L.A.n)}</b> do <b>${esc(L.B.label || L.B.n)}</b> · odjezd ${hm(L.depart)} · start ${Math.round(+$('soc').value)} %</p>
      <div class="cmp"><b>Nejrychleji:</b> ${timeTxt}, ${costTxt}. ${advice}</div>
      <div class="pair">${planCard(c.cheap, 'cheap', L)}${planCard(c.mid, 'mid', L)}${planCard(c.fast, 'fast', L)}</div>
      ${$('plunch') && $('plunch').checked ? '<div id="lunchBox"><p class="mut small">Hledám restaurace u nabíječek…</p></div>' : ''}
      <p class="mut small">Čas = jízda + nabíjení + objížďky. Ceny a časy jsou odhad.</p>`;
  }

  // Seznam zastávek v pořadí jízdy (pro ruční zadání do navigace v autě)
  async function copyRoute(kind) {
    const L = S.lastCmp; if (!L) return;
    const plan = L.cmp[kind];
    const line = (n, label, x, y) => `${n}. ${label}: ${(+y).toFixed(5)}, ${(+x).toFixed(5)}`;
    const rows = plan.stops.map((t, i) => {
      const where = [t.s.addr, t.s.city].filter(Boolean).join(', ');
      return line(i + 1, nm(t.s) + (where ? ' (' + where + ')' : ''), t.s.x, t.s.y);
    });
    rows.push(line(plan.stops.length + 1, 'Cíl ' + (L.B.label || L.B.n), L.B.x, L.B.y));
    const text = rows.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast(`Zkopírováno ${rows.length} bodů. Zadávej je v autě postupně v tomto pořadí.`);
    } catch (e) {
      toast('Schránka není dostupná. Text: ' + text.slice(0, 120));
    }
  }

  // Pošli do auta: do schránky jdou jen souřadnice (v aplikaci Leapmotor fungují lépe než název)
  async function copyForCar(st) {
    const addr = [st.addr, st.city].filter(Boolean).join(', ');
    const text = `${(+st.y).toFixed(5)}, ${(+st.x).toFixed(5)}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Zkopírovány souřadnice. Vlož je do hledání v aplikaci Leapmotor.');
    } catch (e) {
      window.prompt('Zkopíruj a vlož do aplikace Leapmotor:', text);
    }
  }

  function download(filename, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // Trasa jako GPX: start, zastávky, cíl – pro navigaci v autě (USB, Bluetooth, mapy)
  function exportTripGpx(kind) {
    const L = S.lastCmp; if (!L) return;
    const pts = [{ name: 'Start: ' + (L.A.label || L.A.n), lat: L.A.y, lon: L.A.x }]
      .concat(L.cmp[kind].stops.map((t, i) => ({
        name: `${i + 1}. ${nm(t.s)}`, lat: t.s.y, lon: t.s.x,
        desc: `přijedeš ${Math.round(t.arr)} %, nabiješ na ${Math.round(t.tgt)} %, ${t.price == null ? '' : fmt(t.price) + ' Kč/kWh'}`,
      })))
      .concat([{ name: 'Cíl: ' + (L.B.label || L.B.n), lat: L.B.y, lon: L.B.x }]);
    download(`c10-${kind}-${todayStr()}.gpx`, CORE.buildGpx(`Cesta ${kind === 'fast' ? 'nejrychleji' : 'nejlevněji'}`, pts), 'application/gpx+xml');
    toast('GPX uložen. Otevři ho v navigaci nebo ulož na USB.');
  }

  function exportMarksGpx() {
    const pts = Object.entries(S.marks).filter(([, m]) => m.x != null).map(([k, m]) => ({
      name: (S.aliases[k] || m.name) + (m.ok === '1' ? ' ✓' : ' ✗'), lat: m.y, lon: m.x,
      desc: `${m.op || ''} ${m.dc ? m.dc + ' kW DC' : ''} ${m.price != null ? fmt(m.price) + ' Kč/kWh' : ''}`.trim(),
    }));
    if (!pts.length) { toast('Zatím nemáš žádnou označenou stanici.'); return; }
    download(`c10-moje-stanice-${todayStr()}.gpx`, CORE.buildGpx('Moje nabíjecí stanice', pts), 'application/gpx+xml');
  }

  function setShowKind(kind) {
    S.showKind = kind;
    S.lastPlan = { plan: S.lastCmp.cmp[kind] };
    refreshRouteLayer(); fitRoute();
  }

  // ---------- rozjetá cesta a režim pro řidiče ----------
  let watchId = null, wakeLock = null;

  function startTrip(kind) {
    const L = S.lastCmp; if (!L) return;
    const p = L.cmp[kind];
    const trip = {
      kind, A: L.A, B: L.B, depart: L.depart.toISOString(), finish: p.finish, km: p.km,
      startSoc: +$('soc').value, temp: S.weather ? S.weather.temp : null,
      stops: p.stops.map(t => ({ id: t.s.id, name: nm(t.s), addr: t.s.addr, city: t.s.city, x: t.s.x, y: t.s.y, dc: t.s.dc,
        d: t.d, arr: t.arr, tgt: t.tgt, kwh: t.kwh, min: t.min, price: t.price, app: t.app })),
      idx: 0,
    };
    store.set('trip', trip); S.trip = trip;
    openDrive();
  }

  function renderBanner() {
    const t = store.get('trip', null);
    $('tripBanner').innerHTML = t ? `<div class="banner"><span>Rozjetá cesta do <b>${esc(t.B.label || t.B.n)}</b><br><span class="small">${t.stops.length} zastávek · ${t.kind === 'fast' ? 'nejrychleji' : 'nejlevněji'}</span></span><button class="btn m" id="resumeTrip">Pokračovat</button></div>` : '';
  }

  function renderDrive() {
    const t = S.trip;
    if (!t) { $('dBody').innerHTML = '<p>Žádná jízda.</p>'; return; }
    $('dMode').textContent = t.kind === 'fast' ? '⚡ Nejrychleji' : '💰 Nejlevněji';
    const next = t.stops[t.idx];
    const dest = next || t.B;
    const dist = S.gps ? Math.round(CORE.km(S.gps, dest)) : null;
    const gps = S.gps ? `GPS: ${dist} km vzdušnou čarou${next ? ' ke stanici' : ' do cíle'}` : 'GPS: čekám na polohu (povol ji v prohlížeči)';
    // celá zbývající trasa: zastávky od teď až do cíle (start = tvoje poloha)
    const pt = p => `${(+p.y).toFixed(5)},${(+p.x).toFixed(5)}`;
    const restStops = t.stops.slice(t.idx);
    const navQ = new URLSearchParams({ api: '1', destination: pt(t.B), travelmode: 'driving' });
    if (restStops.length) navQ.set('waypoints', restStops.map(pt).join('|'));
    const nav = 'https://www.google.com/maps/dir/?' + navQ.toString();
    const body = next ? `
      <div class="dcard">
        <div class="dlabel">Další zastávka ${t.idx + 1} z ${t.stops.length}</div>
        <div class="dname">${esc(next.name)}</div>
        <div class="dsub">${esc(next.city || '')} · ${next.dc} kW</div>
        <div class="dbigs">
          <div><span>přijedeš</span><b>${Math.round(next.arr)} %</b></div>
          <div><span>nabij na</span><b>${Math.round(next.tgt)} %</b></div>
          <div><span>cena</span><b>${next.price == null ? '?' : fmt(Math.round(next.price * next.kwh))} Kč</b></div>
        </div>
        <div class="dsub">nabíjení ~${dur(next.min)} · ${next.app ? esc(next.app) : ''}</div>
        <div class="dsub">${esc(gps)}</div>
      </div>
      <a class="dbtn go" href="${nav}" target="_blank" rel="noopener">🧭 Navigovat celou trasu do cíle</a>
      <button class="dbtn go" id="dSend">📋 Zkopírovat cíl pro Leapmotor</button>
      <button class="dbtn" id="dRecalc">🔄 Přepočítat z aktuální polohy</button>
      <button class="dbtn ok" id="dDone">✅ Nabito, jedu dál</button>` : `
      <div class="dcard">
        <div class="dlabel">Poslední úsek</div>
        <div class="dname">Do cíle: ${esc(t.B.label || t.B.n)}</div>
        <div class="dsub">dojedeš s cca <b>${Math.round(t.finish)} %</b></div>
        <div class="dsub">${esc(gps)}</div>
      </div>
      <a class="dbtn go" href="${nav}" target="_blank" rel="noopener">🧭 Navigovat celou trasu do cíle</a>
      <button class="dbtn" id="dRecalc">🔄 Přepočítat z aktuální polohy</button>
      <button class="dbtn ok" id="dDone">🏁 Jsem v cíli</button>`;
    const route = t.stops.length ? t.stops.map((s, i) => `${i + 1}. ${esc(s.name)}${i < t.idx ? ' ✓' : ''}`).join('<br>') : 'bez nabíjení';
    $('dBody').innerHTML = body + `<p class="dsub" style="margin-top:16px">${route}</p>`;
  }

  function openDrive() {
    S.trip = store.get('trip', null);
    if (!S.trip) return;
    $('drive').hidden = false;
    renderDrive();
    if (navigator.geolocation && watchId == null) {
      watchId = navigator.geolocation.watchPosition(p => {
        S.gps = { n: 'Moje poloha', label: 'Moje poloha', x: p.coords.longitude, y: p.coords.latitude };
        if (!$('drive').hidden) renderDrive();
      }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
    }
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(l => { wakeLock = l; }).catch(() => {});
  }

  function closeDrive() {
    $('drive').hidden = true;
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    renderBanner();
  }

  function driveDone() {
    const t = S.trip; if (!t) return;
    if (t.idx < t.stops.length) { t.idx++; store.set('trip', t); renderDrive(); }
    else { finishTripRecord(t); store.del('trip'); S.trip = null; closeDrive(); renderHistory(); toast('Dojeto. Dobrou cestu!'); }
  }

  // ---------- Více ----------
  const APP_ROWS = [
    ['ČEZ AC 22 kW', 'cez', 22, 'ac'], ['PRE AC 22 kW', 'pre', 22, 'ac'],
    ['E.ON 75 kW', 'eon', 75, 'dc'], ['E.ON 300 kW', 'eon', 300, 'dc'],
    ['ČEZ 100 kW', 'cez', 100, 'dc'], ['ČEZ 150 kW', 'cez', 150, 'dc'],
    ['PRE 100 kW', 'pre', 100, 'dc'], ['PRE 150 kW', 'pre', 150, 'dc'],
    ['Orlen 150 kW', 'orlen', 150, 'dc'], ['Shell 150 kW', 'shell', 150, 'dc'],
    ['MOL 150 kW', 'mol', 150, 'dc'], ['Ionity 350 kW', 'ionity', 350, 'dc'],
  ];

  function renderMore() {
    const list = CFG.apps.map(a => {
      const sub = a.id === 'pre' ? `<label class="ck" style="margin-left:26px"><input type="checkbox" id="silver" ${S.silver ? 'checked' : ''}> Odebírám elektřinu nebo plyn od PRE (Silver zdarma)</label>` : '';
      return `<label class="ck"><input type="checkbox" data-app="${a.id}" ${S.apps[a.id] ? 'checked' : ''}> ${esc(a.name)}</label>${sub}`;
    }).join('');
    $('apps').innerHTML = list + `<span class="mut small">Platba kartou bez aplikace se počítá vždy.</span>`;
    const night = $('night').checked;
    $('appt').innerHTML = `<table><thead><tr><th>Stojan</th><th class="n">Nejlevněji</th><th>Přes</th></tr></thead><tbody>${APP_ROWS.map(([name, net, kw, mode]) => {
      const st = mode === 'ac' ? { net, dc: 0, ac: kw, kw, src: 'known' } : { net, dc: kw, ac: 0, kw, src: 'known' };
      const b = CORE.bestPrice(st, { ac: mode === 'ac', night, silver: S.silver, enabled: S.apps });
      return `<tr><td>${esc(name)}</td><td class="n"><b>${b ? fmt(b[1]) : '–'}</b> Kč</td><td>${b ? esc(b[0]) : '–'}</td></tr>`;
    }).join('')}</tbody></table><p class="mut small">Ceny za kWh s DPH, v noci podle zaškrtnutí „v noci 20–8 h“ v seznamu.</p>`;
    renderMine();
  }

  function renderMine() {
    const marks = Object.entries(S.marks);
    const rowsM = marks.map(([k, m]) => `<div class="row static">
        <span><span class="t"><i class="dot" style="background:${m.ok === '1' ? CFG.verdicts.my.color : CFG.verdicts.myno.color}"></i><span>${esc(m.name)}</span></span>
        <span class="s">${esc(m.city || '')} ${m.dc ? m.dc + ' kW DC' : ''} · ${m.ok === '1' ? 'nabilo' : 'nenabilo'} · ${esc(m.date || '')}${m.price != null ? ' · ' + fmt(m.price) + ' Kč/kWh' : ''}</span></span>
        <button class="del" data-del-mark="${esc(k)}">Smazat</button></div>`);
    const rowsN = S.manualList.map((m, i) => `<div class="row static">
        <span><span class="t"><i class="dot" style="background:${m.ok === '1' ? CFG.verdicts.my.color : CFG.verdicts.myno.color}"></i><span>${esc(m.n)}</span></span>
        <span class="s">${m.kw} kW · ${fmt(+m.p)} Kč/kWh · ${m.ok === '1' ? 'nabilo' : 'nenabilo'} · ${esc(m.d || '')}</span></span>
        <button class="del" data-del-man="${i}">Smazat</button></div>`);
    $('mylist').innerHTML = (rowsM.concat(rowsN).join('')) || '<p class="mut">Zatím nic. Najdi na mapě stanici, kde ti to fungovalo, a označ ji „Nabilo“.</p>';
  }

  function renderHw() {
    $('hw').innerHTML = CFG.hardware.map((h, i) => `<option value="${i}">${esc(h.name)}</option>`).join('');
    const show = () => {
      const h = CFG.hardware[+$('hw').value];
      const lab = { ok: 'Nabije', lik: 'Pravděpodobně nabije', chk: 'Ověř štítek', no: 'Spíš nenabije', bad: 'Nenabije' }[h.v];
      const col = CFG.verdicts[h.v] ? CFG.verdicts[h.v].color : '#888';
      $('hwv').innerHTML = `<b style="color:${col}">${lab}</b><br>${esc(h.t)}`;
    };
    $('hw').onchange = show; show();
  }

  // ---------- zobrazení ----------
  function renderAll() {
    renderMap();
    if (S.view === 'list') renderList();
    if (S.view === 'more') renderMore();
    if (S.sel && !$('sheet').hidden) {
      const again = S.stations.find(x => x.key === S.sel.key) || S.manual.find(x => x.id === S.sel.id);
      if (again) openSheet(again);
    }
    refreshRouteLayer();
    updateInfo();
  }

  function showView(v) {
    S.view = v;
    for (const id of ['map', 'route', 'list', 'more']) $('v-' + id).hidden = id !== v;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    if (v === 'map' && S.map) setTimeout(() => { S.map.invalidateSize(); if (S.pendingFit) fitRoute(); }, 60);
    if (v === 'list') renderList();
    if (v === 'more') { renderMore(); renderHistory(); }
    if (v === 'route') renderBanner();
    window.scrollTo({ top: 0 });
  }

  // ---------- události ----------
  function wire() {
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showView(b.dataset.view));
    document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
      S.compat = b.dataset.c; S.shown = 40;
      document.querySelectorAll('[data-c]').forEach(c => c.setAttribute('aria-pressed', c === b));
      renderMap(); if (S.view === 'list') renderList(); // seznam se počítá jen když je vidět
    });
    document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
      S.power = b.dataset.f; S.shown = 40;
      document.querySelectorAll('[data-f]').forEach(c => c.setAttribute('aria-pressed', c === b));
      renderMap(); if (S.view === 'list') renderList();
    });
    ['from', 'to', 'night', 'srt', 'inview'].forEach(i => $(i).addEventListener('input', () => { S.shown = 40; renderList(); if (i === 'night') renderMore(); if (S.sel) openSheet(S.sel); }));
    $('qs').addEventListener('input', () => { S.shown = 40; renderList(); });
    $('more').onclick = () => { S.shown += 40; renderList(); };
    $('list').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) openSheet(S.byId.get(b.dataset.id)); });

    $('sheetBody').addEventListener('click', e => {
      const b = e.target.closest('[data-mark]'); if (b) { markSelected(b.dataset.mark); return; }
      if (e.target.closest('[data-send]') && S.sel && S.sel.x != null) { copyForCar({ name: nm(S.sel), addr: S.sel.addr, city: S.sel.city, x: S.sel.x, y: S.sel.y }); return; }
      if (e.target.closest('[data-alias]') && S.sel) {
        const v = $('aliasIn').value.trim(), key = S.sel.key;
        if (v) S.aliases[key] = v; else delete S.aliases[key];
        store.set('aliases', S.aliases);
        rebuild(); renderAll();
        const again = S.stations.find(x => x.key === key); if (again) openSheet(again);
        toast(v ? 'Jméno uloženo' : 'Jméno smazáno');
      }
    });
    $('sheetClose').onclick = closeSheet;
    $('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

    $('locate').onclick = async () => {
      try {
        const g = await locate();
        S.map.setView([g.y, g.x], 13);
        if (S.meLayer) S.meLayer.remove();
        S.meLayer = L.circleMarker([g.y, g.x], { radius: 8, color: '#fff', weight: 3, fillColor: '#2f6fd6', fillOpacity: 1 }).addTo(S.map);
        toast('Poloha nalezena');
      } catch (e) { toast('Poloha není dostupná. Povol ji v nastavení prohlížeče.'); }
    };

    // plánovač
    $('pA').addEventListener('change', () => { S.pt.A = null; });
    $('pB').addEventListener('change', () => { S.pt.B = null; });
    $('pickA').onclick = () => { S.pickMode = S.pickMode === 'A' ? null : 'A'; syncPickButtons(); if (S.pickMode) { toast('Ťukni do mapy na místo startu'); showView('map'); } };
    $('gpsA').onclick = async () => {
      try { const g = await locate(); setPoint('A', g); toast('Start nastaven na tvou polohu'); }
      catch (e) { toast('Poloha není dostupná. Povol ji v nastavení prohlížeče.'); }
    };
    $('pickB').onclick = () => { S.pickMode = S.pickMode === 'B' ? null : 'B'; syncPickButtons(); if (S.pickMode) { toast('Ťukni do mapy na cíl'); showView('map'); } };
    $('pgo').onclick = doPlan;
    $('pclr').onclick = () => {
      // vrátí plánovač do výchozího stavu (rozjetá cesta se nemaže)
      S.pt = { A: null, B: null }; savePt(); S.lastPlan = null; S.lastCmp = null;
      $('pA').value = ''; $('pB').value = ''; $('pkm').value = ''; $('plres').innerHTML = '';
      S.vias = []; store.set('vias', S.vias); renderVias();
      $('plunch').checked = false; $('plunchT').value = '12:00';
      $('pmw').checked = true; $('pres').value = String(S.set.reserve);
      $('pt').value = '08:00'; $('pd').value = todayStr();
      refreshRouteLayer(); updateCons();
      saveOpts();
      toast('Plánovač vyčištěn');
    };
    $('plres').addEventListener('click', e => {
      const bt = e.target.closest('[data-trip]'); if (bt) { startTrip(bt.dataset.trip); return; }
      const cr = e.target.closest('[data-cpyroute]'); if (cr) { copyRoute(cr.dataset.cpyroute); return; }
      const bg = e.target.closest('[data-gpx]'); if (bg) { exportTripGpx(bg.dataset.gpx); return; }
      const bs = e.target.closest('[data-show]'); if (bs) { setShowKind(bs.dataset.show); showView('map'); return; }
      const b = e.target.closest('[data-stop]'); if (b) openSheet(S.byId.get(b.dataset.stop));
    });
    $('tripBanner').addEventListener('click', e => { if (e.target.id === 'resumeTrip') openDrive(); });
    $('dBody').addEventListener('click', e => {
      if (e.target.closest('#dDone')) driveDone();
      if (e.target.closest('#dRecalc')) { closeDrive(); showView('route'); $('pnow').click(); }
      if (e.target.closest('#dSend') && S.trip) {
        const n = S.trip.stops[S.trip.idx] || S.trip.B;
        copyForCar({ name: n.name || n.label || n.n, addr: n.addr, city: n.city, x: n.x, y: n.y });
      }
    });
    $('dClose').onclick = closeDrive;
    $('dCancel').onclick = () => { if (confirm('Opravdu zrušit celou cestu?')) { store.del('trip'); S.trip = null; closeDrive(); } };
    ['soc', 'pd', 'pto', 'pres', 'pmw'].forEach(i => $(i).addEventListener('input', updateCons));
    $('soc').value = S.soc;
    const mem = store.get('memSoc', null);
    if (mem && mem.soc) { S.soc = mem.soc; $('soc').value = mem.soc; store.set('soc', mem.soc); }
    renderSocMem();
    $('saveSoc').onclick = saveSocMem;
    $('cSave').onclick = saveCalib;
    $('pnow').onclick = async () => {
      if (!S.pt.B && !$('pB').value.trim()) { toast('Nejdřív zadej cíl'); return; }
      const v = prompt('Kolik % baterie máš teď?', $('soc').value);
      if (v === null) return;
      const pct = Math.max(0, Math.min(100, Math.round(+v)));
      if (!(pct >= 0)) { toast('Zadej číslo, např. 45'); return; }
      $('soc').value = pct; $('socv').textContent = pct + ' %';
      try { const A = await locate(); setPoint('A', A); }
      catch (e) { toast('Poloha není dostupná, počítám ze startu v poli Odkud'); }
      const now = new Date();
      $('pd').value = todayStr();
      $('pt').value = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      saveSocMem();
      await doPlan();
      const B = S.pt.B, A2 = S.pt.A;
      if (A2 && B) {
        const c = activeBase() || (CORE.isWinter(new Date()) ? CFG.consumption.winter : CFG.consumption.summer);
        const roadKm = (+$('pkm').value || CORE.km(A2, B) * CFG.route.fallbackRoadFactor);
        const needKwh = roadKm * c / 100;
        const availKwh = pct / 100 * CFG.car.batteryKwh;
        const resKwh = (+$('pres').value) / 100 * CFG.car.batteryKwh;
        const spare = availKwh - resKwh - needKwh;
        const msg = spare >= 0
          ? `<b>Dojedeš bez nabíjení.</b> Do cíle cca ${Math.round(roadKm)} km, na cíli zbyde cca ${Math.round(spare / (c / 100))} km dojezdu nad rezervu.`
          : `<b>Bez nabíjení nedojedeš.</b> Do cíle cca ${Math.round(roadKm)} km, chybí cca ${fmt(-spare, 1)} kWh nad rezervu. Nabij na cestě (plán níže).`;
        $('plres').insertAdjacentHTML('afterbegin', `<div class="card reach ${spare >= 0 ? 'ok' : 'warn'}">${msg}</div>`);
      }
    };
    $('plunch').onchange = () => { if (S.lastCmp) { $('plres').innerHTML = renderCompare(); if ($('plunch').checked) fillLunch(S.lastCmp); } };
    $('plunchT').onchange = () => { if (S.lastCmp && $('plunch').checked) fillLunch(S.lastCmp); };
    attachSuggest('pA');
    attachSuggest('pB');
    $('cClear').onclick = clearCalib;
    renderCalib();
    $('pd').value = todayStr();
    $('pt').value = '08:00';
    $('pto').value = String(S.set.chargeTo);
    $('pres').value = String(S.set.reserve);
    $('pA').value = S.pt.A ? S.pt.A.label : '';
    renderVias();
    $('addVia').onclick = addVia;
    $('pB').value = S.pt.B ? S.pt.B.label : '';
    updateCons();

    // Více – aplikace
    $('apps').addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.app) S.apps[t.dataset.app] = t.checked;
      if (t.id === 'silver') S.silver = t.checked;
      saveApps(); renderMore(); renderMap(); if (S.view === 'list') renderList();
    });
    // Více – stojany
    renderHw();
    $('mf').addEventListener('submit', e => {
      e.preventDefault();
      const n = $('m_n').value.trim(); if (!n) return;
      S.manualList.push({ n, kw: +$('m_kw').value || 0, p: +$('m_p').value || 0, ok: $('m_ok').value, d: new Date().toLocaleDateString('cs-CZ') });
      store.set('manualList', S.manualList); $('m_n').value = '';
      rebuild(); renderMore(); renderList(); toast('Uloženo');
    });
    $('gpxMine').onclick = exportMarksGpx;
    $('fbExport').onclick = exportFeedback;
    ['pmw', 'plunch', 'plunchT', 'pkm'].forEach(id => $(id).addEventListener('change', saveOpts));
    $('mylist').addEventListener('click', e => {
      const bm = e.target.closest('[data-del-mark]');
      if (bm) { delete S.marks[bm.dataset.delMark]; saveMarks(); rebuild(); renderAll(); renderMore(); return; }
      const bn = e.target.closest('[data-del-man]');
      if (bn) { S.manualList.splice(+bn.dataset.delMan, 1); store.set('manualList', S.manualList); rebuild(); renderAll(); renderMore(); }
    });

    // Nastavení
    $('setTo').value = String(S.set.chargeTo);
    $('setRes').value = String(S.set.reserve);
    $('setMin').value = String(S.set.minArr);
    $('setTo').onchange = e => { S.set.chargeTo = +e.target.value; store.set('chargeTo', S.set.chargeTo); $('pto').value = e.target.value; };
    $('setRes').onchange = e => { S.set.reserve = +e.target.value; store.set('reserve', S.set.reserve); $('pres').value = e.target.value; updateCons(); };
    $('setMin').onchange = e => { S.set.minArr = +e.target.value || 7; store.set('minArr', S.set.minArr); };
    $('pto').onchange = e => { S.set.chargeTo = +e.target.value; store.set('chargeTo', S.set.chargeTo); $('setTo').value = e.target.value; };
    $('pres').onchange = e => { S.set.reserve = +e.target.value; store.set('reserve', S.set.reserve); $('setRes').value = e.target.value; updateCons(); };

    // Data: import XLSX z MPO
    $('file').addEventListener('change', async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      toast('Zpracovávám soubor…');
      try {
        if (!window.XLSX) throw new Error('knihovna XLSX se nenačetla');
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
        const m = CORE.parseMpo(aoa);
        if (!m.rows.length) throw new Error('nenašel jsem žádné stanice');
        if (!store.set('mpo', m)) return;
        S.rows = m.rows; S.dataAt = m.at; S.ownData = true;
        rebuild(); renderAll(); toast(`Načteno ${m.rows.length} stanic`);
      } catch (err) { toast('Soubor se nepodařilo přečíst: ' + err.message); }
    });
    $('resetData').onclick = async () => {
      store.del('mpo');
      try { await loadBase(); rebuild(); renderAll(); toast('Vrácena vestavěná data'); } catch (e) { toast('Vestavěná data se nenačetla.'); }
    };

    // Záloha
    $('exp').onclick = () => {
      const data = { typ: 'c10-zaloha', verze: 1, ulozeno: new Date().toISOString(), marks: S.marks, manualList: S.manualList, apps: S.apps, silver: S.silver, set: S.set, soc: S.soc, pt: S.pt };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `c10-zaloha-${todayStr()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
    };
    $('impb').addEventListener('change', async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (j.typ !== 'c10-zaloha') throw new Error('není to záloha z této aplikace');
        S.marks = j.marks || {}; S.manualList = j.manualList || []; S.apps = Object.assign({}, defaultApps, j.apps || {});
        S.silver = !!j.silver; S.set = Object.assign(S.set, j.set || {}); S.soc = j.soc || S.soc; S.pt = j.pt || S.pt;
        saveMarks(); store.set('manualList', S.manualList); saveApps(); store.set('chargeTo', S.set.chargeTo); store.set('reserve', S.set.reserve); store.set('minArr', S.set.minArr); savePt();
        rebuild(); renderAll(); toast('Záloha obnovena'); location.reload();
      } catch (err) { toast('Zálohu se nepodařilo obnovit: ' + err.message); }
    });
  }

  function fillTowns() {
    $('towns').innerHTML = CFG.towns.map(t => `<option value="${esc(t[0])}">`).join('');
  }

  async function init() {
    initMap();
    wire();
    fillTowns();
    restoreOpts(); $('plunch').dispatchEvent(new Event('change'));
    try { await loadBase(); } catch (e) {
      S.rows = []; S.dataAt = '';
      toast('Data stanic se nenačetla. Zkontroluj připojení nebo nahraj XLSX v Více.');
    }
    rebuild();
    renderAll();
    updateInfo();
    // jídlo (1,8 MB) se stahuje na pozadí, až když už jsou stanice vidět
    loadFood().then(fd => {
      S.foodIdx = fd && fd.rows ? buildFoodIndex(fd.rows) : null;
      S.foodAt = fd ? fd.at : '';
      if (S.view === 'list') renderList();
    });
    renderBanner();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  init();
})();
