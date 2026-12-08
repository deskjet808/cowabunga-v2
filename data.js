/* Cowabunga data layer: fetch, cache, and build the hour-by-hour model.
   Every source is tracked separately (status, when it was fetched, any error) so the screen can
   say exactly what is fresh and what is not, instead of silently showing old numbers. */
window.CowData = (() => {
  'use strict';
  const C = window.DAWNIE;
  const E = window.CowEngine;

  /* ---------------- Time (Brisbane is always UTC+10, no daylight saving) ---------------- */
  const BNE = 10 * 3600e3;
  const nowStr = () => new Date(Date.now() + BNE).toISOString().slice(0, 16);
  const toMin = (s) => Date.parse((s.length === 10 ? s + 'T00:00' : s.slice(0, 16)) + 'Z') / 60000;
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const leadDays = (d) => Math.round((toMin(d) - toMin(nowStr().slice(0, 10))) / 1440);

  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  };

  /* ---------------- Your spots ---------------- */
  // "My spots": every break flagged `mine` in config.js, ordered north to south so the list reads like the coast.
  const SPOTS = C.spots.filter((s) => s.mine).sort((a, b) => b.lat - a.lat);
  const BUOYS = C.buoys.filter((b) => !b.upstream && b.region === 'sc');
  const spotById = (id) => SPOTS.find((s) => s.id === id);

  /* ---------------- Fetching ---------------- */
  async function getJSON(url, ms = 15000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  const MARINE_VARS = [
    'wave_height', 'wave_direction', 'wave_period',
    'swell_wave_height', 'swell_wave_direction', 'swell_wave_period',
    'secondary_swell_wave_height', 'secondary_swell_wave_direction', 'secondary_swell_wave_period',
    'wind_wave_height', 'wind_wave_direction', 'sea_level_height_msl',
  ].join(',');
  const lls = (pts) => `latitude=${pts.map((p) => p.lat).join(',')}&longitude=${pts.map((p) => p.lon).join(',')}`;
  const DAYS = C.outlook.days;

  const fetchMarine = () => getJSON(`https://marine-api.open-meteo.com/v1/marine?${lls([...SPOTS, ...BUOYS])}`
    + `&hourly=${MARINE_VARS}&timezone=Australia%2FBrisbane&past_days=1&forecast_days=${DAYS}&cell_selection=sea`);

  const fetchWind = () => getJSON(`https://api.open-meteo.com/v1/forecast?${lls(SPOTS)}`
    + '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&daily=sunrise,sunset'
    + `&wind_speed_unit=kmh&timezone=Australia%2FBrisbane&past_days=1&forecast_days=${DAYS}`);

  // Second opinions: GFS waves (also fills days 10 to 16), ECMWF waves, ECMWF + GFS wind. Each is optional.
  async function fetchModels() {
    const ll = `?${lls(SPOTS)}&timezone=Australia%2FBrisbane&forecast_days=${DAYS}`;
    const MV = MARINE_VARS.replace(',sea_level_height_msl', '');
    const res = await Promise.allSettled([
      getJSON(`https://marine-api.open-meteo.com/v1/marine${ll}&cell_selection=sea&models=ncep_gfswave025&hourly=${MV}`),
      getJSON(`https://marine-api.open-meteo.com/v1/marine${ll}&cell_selection=sea&models=ecmwf_wam025&hourly=wave_height`),
      getJSON(`https://api.open-meteo.com/v1/forecast${ll}&models=ecmwf_ifs025,gfs_seamless&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh`),
    ]);
    const arr = (r) => (r.status === 'fulfilled' ? (Array.isArray(r.value) ? r.value : [r.value]).map((x) => x.hourly) : []);
    if (res.every((r) => r.status !== 'fulfilled')) throw res[0].reason;
    return { gfs: arr(res[0]), ec: arr(res[1]), wind: arr(res[2]) };
  }

  const CKAN = 'https://www.data.qld.gov.au/api/3/action/datastore_search';
  async function fetchTides() {
    const port = C.tides.mooloolaba;
    const today = nowStr().slice(0, 10);
    const byYear = {};
    for (let i = -1; i <= DAYS + 1; i++) {
      const d = addDays(today, i);
      (byYear[d.slice(0, 4)] ||= []).push(`${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`);
    }
    let recs = [];
    for (const [y, ds] of Object.entries(byYear)) {
      const id = port.resources[y];
      if (!id) continue;
      const j = await getJSON(`${CKAN}?resource_id=${id}&limit=300&filters=${encodeURIComponent(JSON.stringify({ Date: ds }))}`);
      recs = recs.concat(j.result.records);
    }
    const list = recs.map((r) => {
      const [d, m, y] = r.Date.split('/');
      const t = `${y}-${m}-${d}T${r.Time.padStart(5, '0')}`;
      return { t, m: toMin(t), h: +r.Reading, hi: String(r.Ind).trim() === '1' };
    }).sort((a, b) => a.m - b.m);
    if (list.length < 4) throw new Error('No tide table published for these dates');
    return { mooloolaba: list };
  }

  async function fetchBuoys() {
    const parse = (r) => {
      const n = (v) => { const x = +v; return isNaN(x) || x <= -90 ? null : x; };
      return { t: String(r.DateTime).trim().slice(0, 16), hs: n(r.Hs), hmax: n(r.Hmax), tp: n(r.Tp), dir: n(r.Direction), sst: n(r.SST) };
    };
    let rows;
    try {
      const j = await getJSON(`${CKAN}?resource_id=${C.waveResourceId}&limit=500&sort=${encodeURIComponent('Seconds desc')}`
        + `&filters=${encodeURIComponent(JSON.stringify({ Site: BUOYS.map((b) => b.site) }))}`);
      rows = j.result.records.map((r) => ({ site: r.Site, ...parse(r) }));
    } catch (e) {
      const r = await fetch('https://apps.des.qld.gov.au/data-sets/waves/wave-7dayopdata.csv');
      if (!r.ok) throw e;
      const lines = (await r.text()).split(/\r?\n/);
      const hdr = lines[1].split(',').map((s) => s.trim());
      const want = new Set(BUOYS.map((b) => b.site));
      rows = lines.slice(2).map((l) => l.split(',')).filter((c) => want.has(c[0]))
        .map((c) => { const o = {}; hdr.forEach((h, i) => (o[h] = c[i])); return { site: o.Site, ...parse(o) }; });
    }
    const by = {};
    for (const r of rows) if (r.hs > 0) (by[r.site] ||= []).push(r);
    const cutoff = toMin(nowStr()) - 26 * 60;
    for (const k of Object.keys(by)) by[k] = by[k].filter((r) => toMin(r.t) >= cutoff).sort((a, b) => (a.t < b.t ? -1 : 1));
    return by;
  }

  // The live wind and beach safety files are written by the jobs on the main app. A preview copy hosted
  // anywhere else reads them from there, so it always shows current readings.
  const DATA_BASE = location.pathname.startsWith('/surf-forecast/') || !/github\.io$/.test(location.hostname) ? '' : 'https://deskjet808.github.io/surf-forecast/';
  const fetchLive = () => getJSON(DATA_BASE + 'data/live.json?' + Math.floor(Date.now() / 120000), 8000);
  const fetchSafety = () => getJSON(DATA_BASE + 'data/safety.json?' + Math.floor(Date.now() / 3600000), 8000);

  /* ---------------- Cache ---------------- */
  // Nearby spots share a model grid cell, so many hourly blocks are identical: store each one once.
  function pack(raw) {
    const pool = [], seen = new Map();
    const ref = (o) => { if (!o) return o; const k = JSON.stringify(o); if (!seen.has(k)) { seen.set(k, pool.length); pool.push(o); } return { $r: seen.get(k) }; };
    const loc = (a) => a && a.map((x) => ({ ...x, hourly: ref(x.hourly) }));
    const ext = raw.ext && Object.fromEntries(Object.entries(raw.ext).map(([k, a]) => [k, a.map(ref)]));
    return { ...raw, marine: loc(raw.marine), wind: loc(raw.wind), ext, $pool: pool };
  }
  function unpack(p) {
    if (!p || !p.$pool) return p;
    const get = (o) => (o && o.$r != null ? p.$pool[o.$r] : o);
    const loc = (a) => a && a.map((x) => ({ ...x, hourly: get(x.hourly) }));
    const ext = p.ext && Object.fromEntries(Object.entries(p.ext).map(([k, a]) => [k, a.map(get)]));
    const { $pool, ...raw } = p;
    return { ...raw, marine: loc(p.marine), wind: loc(p.wind), ext };
  }
  const CACHE_KEY = 'cowabunga:data:v1';
  const SPOT_KEY = [...SPOTS.map((s) => s.id), ...BUOYS.map((b) => b.site)].join(',');
  const loadCache = () => { const d = store.get(CACHE_KEY); return d && d.key === SPOT_KEY ? { ...d, raw: unpack(d.raw) } : null; };
  const saveCache = (raw, fetched) => store.set(CACHE_KEY, { key: SPOT_KEY, fetched, raw: pack(raw) });

  /* ---------------- Load everything, source by source ---------------- */
  // Returns { raw, sources } where sources[name] = { state: 'ok'|'stale'|'failed', fetched: epoch ms, error }
  async function load({ force = false } = {}) {
    const cached = loadCache();
    const ageMin = cached ? (Date.now() - cached.fetched) / 60000 : Infinity;
    if (cached && !force && ageMin < C.ui.cacheMinutes) {
      return { raw: cached.raw, sources: cached.sources || {}, fromCache: true };
    }
    const names = ['marine', 'wind', 'ext', 'tides', 'buoys'];
    const jobs = [fetchMarine(), fetchWind(), fetchModels(), fetchTides(), fetchBuoys()];
    const res = await Promise.allSettled(jobs);
    const raw = {}, sources = {};
    res.forEach((r, i) => {
      const k = names[i];
      if (r.status === 'fulfilled') { raw[k] = r.value; sources[k] = { state: 'ok', fetched: Date.now() }; }
      else if (cached && cached.raw[k]) { raw[k] = cached.raw[k]; sources[k] = { state: 'stale', fetched: (cached.sources && cached.sources[k] && cached.sources[k].fetched) || cached.fetched, error: String(r.reason && r.reason.message || r.reason) }; }
      else sources[k] = { state: 'failed', fetched: null, error: String(r.reason && r.reason.message || r.reason) };
    });
    if (!raw.marine || !raw.wind) {
      // Without waves and wind there is no forecast. Fall back to the last good copy, clearly marked.
      if (cached && cached.raw.marine && cached.raw.wind) return { raw: cached.raw, sources: { ...cached.sources, marine: { state: 'stale', fetched: cached.fetched }, wind: { state: 'stale', fetched: cached.fetched } }, fromCache: true, offline: true };
      throw new Error(sources.marine.error || sources.wind.error || 'No forecast data');
    }
    saveCache(raw, Date.now());
    const d = store.get(CACHE_KEY); if (d) { d.sources = sources; store.set(CACHE_KEY, d); }
    return { raw, sources };
  }

  /* ---------------- Tide ---------------- */
  function attachTide(hours, ext) {
    if (ext && ext.length > 1) {
      for (const h of hours) {
        const m = toMin(h.t);
        const k = ext.findIndex((e) => e.m > m);
        if (k <= 0) { h.tide = null; continue; }
        const a = ext[k - 1], b = ext[k];
        const s = (1 - Math.cos((Math.PI * (m - a.m)) / (b.m - a.m))) / 2;
        h.tide = { h: a.h + (b.h - a.h) * s, rising: !a.hi, norm: a.hi ? 1 - s : s, src: 'msq' };
      }
      return;
    }
    // Fallback: modelled sea level from Open-Meteo.
    const byDay = {};
    for (const h of hours) {
      if (h.sl == null) continue;
      const d = (byDay[h.date] ||= { min: 1e9, max: -1e9 });
      d.min = Math.min(d.min, h.sl); d.max = Math.max(d.max, h.sl);
    }
    hours.forEach((h, i) => {
      if (h.sl == null) { h.tide = null; return; }
      const d = byDay[h.date], nx = hours[i + 1];
      h.tide = { h: h.sl, rising: nx ? nx.sl > h.sl : false, norm: (h.sl - d.min) / Math.max(0.01, d.max - d.min), src: 'om' };
    });
  }

  /* ---------------- The model: every hour at every spot ---------------- */
  function build(raw) {
    const { marine, wind } = raw;
    const sun = {};
    const D = wind[0].daily;
    D.time.forEach((d, i) => (sun[d] = { rise: D.sunrise[i], set: D.sunset[i] }));
    const ext = raw.ext || null;
    const idx = (H) => (H && H.time ? new Map(H.time.map((t, i) => [t, i])) : new Map());
    const pick = (S, k, i) => (S && S[k] && i != null ? S[k][i] : null);
    const spots = SPOTS.map((spot, si) => {
      const M = marine[si].hourly, W = wind[si].hourly;
      const G = ext && ext.gfs[si], Ec = ext && ext.ec[si], X = ext && ext.wind[si];
      const wIdx = idx(W), gIdx = idx(G), eIdx = idx(Ec), xIdx = idx(X);
      const hours = [];
      M.time.forEach((t, i) => {
        const wi = wIdx.get(t);
        if (wi == null) return;
        let S = M, j = i, src = 'om';
        if (pick(M, 'swell_wave_height', i) == null) { S = G; j = gIdx.get(t); src = 'gfs'; }
        const g = (k) => pick(S, k, j);
        if (g('swell_wave_height') == null) return;
        const xi = xIdx.get(t);
        hours.push({
          t, date: t.slice(0, 10), hour: +t.slice(11, 13), src,
          sw: { h: g('swell_wave_height'), d: g('swell_wave_direction'), p: g('swell_wave_period') },
          sw2: { h: g('secondary_swell_wave_height'), d: g('secondary_swell_wave_direction'), p: g('secondary_swell_wave_period') },
          ww: { h: g('wind_wave_height'), d: g('wind_wave_direction') },
          wind: { s: W.wind_speed_10m[wi], d: W.wind_direction_10m[wi], g: W.wind_gusts_10m[wi] },
          sl: pick(M, 'sea_level_height_msl', i),
          ens: {
            wave: [pick(M, 'wave_height', i), pick(G, 'wave_height', gIdx.get(t)), pick(Ec, 'wave_height', eIdx.get(t))].filter((v) => v != null),
            ws: [W.wind_speed_10m[wi], pick(X, 'wind_speed_10m_ecmwf_ifs025', xi), pick(X, 'wind_speed_10m_gfs_seamless', xi)].filter((v) => v != null),
            wd: [W.wind_direction_10m[wi], pick(X, 'wind_direction_10m_ecmwf_ifs025', xi), pick(X, 'wind_direction_10m_gfs_seamless', xi)].filter((v) => v != null),
          },
        });
      });
      attachTide(hours, raw.tides && raw.tides[spot.tidePort]);
      return { spot, hours };
    });
    const buoyFc = BUOYS.map((b, i) => marine[SPOTS.length + i] && marine[SPOTS.length + i].hourly);
    return { spots, sun, buoyFc, tideList: (raw.tides && raw.tides.mooloolaba) || [] };
  }

  // Apply your limits: (re)rate every hour. Call again whenever limits change; no refetch needed.
  function rateAll(model, limits) {
    const R = E.withLimits(C.rating, limits);
    model.R = R;
    for (const sp of model.spots) for (const h of sp.hours) h.r = E.rate(R, sp.spot, h);
    return model;
  }

  /* ---------------- Day blocks: Dawn / Midday / Arvo ---------------- */
  const BLOCKS = [
    { id: 'dawn', name: 'Dawn', range: 'first light to 10am' },
    { id: 'mid', name: 'Midday', range: '10am to 2pm' },
    { id: 'arvo', name: 'Arvo', range: '2pm to dusk' },
  ];
  function lightOf(model, date) {
    const s = model.sun[date], day0 = toMin(date), pad = C.rating.morning.firstLightBeforeSunrise;
    return {
      first: s && s.rise ? toMin(s.rise) - pad : day0 + 5 * 60,
      last: s && s.set ? toMin(s.set) + pad : day0 + 18 * 60 + 30,
      rise: s && s.rise, set: s && s.set,
    };
  }
  function blockSpan(model, date, id) {
    const day0 = toMin(date), L = lightOf(model, date), a = C.rating.morning.endHour, b = 14;
    if (id === 'dawn') return { startH: Math.ceil((L.first - day0) / 60), endH: a, m0: L.first, m1: day0 + a * 60 };
    if (id === 'mid') return { startH: a, endH: b, m0: day0 + a * 60, m1: day0 + b * 60 };
    return { startH: b, endH: Math.floor((L.last - day0) / 60) + 1, m0: day0 + b * 60, m1: L.last };
  }
  const blockOpen = (model, date, id) => blockSpan(model, date, id).m1 > toMin(nowStr());
  function currentBlock(model) {
    const today = nowStr().slice(0, 10);
    const b = BLOCKS.find((x) => blockOpen(model, today, x.id));
    return b ? b.id : 'dawn';
  }
  // Days to offer: today (if any block is left) then forward.
  function dayList(model, n) {
    let start = nowStr().slice(0, 10);
    if (!blockOpen(model, start, 'arvo')) start = addDays(start, 1);
    const have = new Set(model.spots[0].hours.map((h) => h.date));
    return Array.from({ length: n }, (_, i) => addDays(start, i)).filter((d) => have.has(d));
  }

  // The best hour at a spot in one block of one day. Null once that block is over.
  function slotFor(model, sp, date, id) {
    const span = blockSpan(model, date, id), now = toMin(nowStr());
    if (span.m1 <= now) return null;
    const hrs = sp.hours.filter((h) => h.date === date && h.hour >= span.startH && h.hour < span.endH);
    const nowH = nowStr().slice(0, 13);
    const live = hrs.filter((h) => h.t.slice(0, 13) >= nowH);
    const pool = live.length ? live : hrs;
    if (!pool.length) return null;
    let best = pool[0];
    for (const h of pool) if (h.r.score > best.r.score + 1e-9) best = h;
    return { sp, date, hrs, best, block: id, ...span };
  }

  // Tide highs and lows for one date.
  const tidesOn = (model, date) => model.tideList.filter((e) => e.t.slice(0, 10) === date);

  return {
    C, E, SPOTS, BUOYS, spotById, BLOCKS,
    load, build, rateAll, store,
    fetchLive, fetchSafety,
    nowStr, toMin, addDays, leadDays,
    lightOf, blockSpan, blockOpen, currentBlock, dayList, slotFor, tidesOn,
  };
})();
