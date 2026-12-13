/* Cowabunga: where should I paddle out, and when? No build step, no dependencies.
   Rating rules: config.js (rules) + engine.js (maths). Data: data.js. This file is only the screens. */
(() => {
  'use strict';
  const D = window.CowData, E = D.E, C = D.C;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- Settings (saved on this phone) ---------------- */
  const S = {
    limits: { ...E.DEFAULT_LIMITS, ...(D.store.get('cowabunga:limits') || {}) },
    units: D.store.get('cowabunga:units') || 'm',
    hidden: new Set(D.store.get('cowabunga:hidden') || []),
    save() { D.store.set('cowabunga:limits', this.limits); D.store.set('cowabunga:units', this.units); D.store.set('cowabunga:hidden', [...this.hidden]); },
  };
  const visibleSpots = (model) => model.spots.filter((sp) => !S.hidden.has(sp.spot.id));

  /* ---------------- Formatting ---------------- */
  const NB = ' ';
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const wdOf = (d) => WD[new Date(d + 'T00:00Z').getUTCDay()];
  const dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const niceName = (sp) => sp.name.replace(/, (Noosa|Caloundra|Maroochydore|Alexandra|Buddina|Dicky|Bokarina|Mudjimba|Yaroomba|Pumicestone).*$/, '');
  const clock = (s) => { const h = +s.slice(11, 13), m = s.slice(14, 16); return (h % 12 || 12) + (m === '00' ? '' : ':' + m) + (h < 12 ? 'am' : 'pm'); };
  const hourLbl = (h) => (h === 0 ? '12am' : h < 12 ? h + 'am' : h === 12 ? '12pm' : h - 12 + 'pm');
  const today = () => D.nowStr().slice(0, 10);
  const dayName = (d) => (d === today() ? 'Today' : d === D.addDays(today(), 1) ? 'Tomorrow' : wdOf(d));
  const FT = 3.28084;
  const len = (m, dp = 1) => (S.units === 'ft' ? (m * FT).toFixed(dp) + NB + 'ft' : m.toFixed(dp) + NB + 'm');
  const lenNum = (m) => (S.units === 'ft' ? +(m * FT).toFixed(1) : +m.toFixed(1));
  const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const agoStr = (s) => ago(D.toMin(s) * 60000 - 10 * 3600e3); // Brisbane "YYYY-MM-DDTHH:MM" to epoch ms
  const cmp = E.cmp;
  const R = () => model.R;

  /* ---------------- Words for the facts ---------------- */
  const windWords = (f) => {
    if (f.missing) return 'no wind data';
    const s = Math.round(f.speed);
    if (f.cat === 'glassy') return `glassy, ${s}${NB}km/h`;
    const kind = f.cat === 'offshore' ? 'offshore' : f.cat === 'cross' ? 'cross-shore' : 'onshore';
    return `${s}${NB}km/h ${cmp(f.dir)} ${kind}${f.sheltered ? ' (sheltered by the headland)' : ''}` + (f.gust > C.rating.wind.gustPenaltyFrom ? `, gusts ${Math.round(f.gust)}` : '');
  };
  const tideWords = (t) => (!t ? 'no tide data' : `${t.norm < 0.25 ? 'low' : t.norm > 0.75 ? 'high' : 'mid'}${t.norm >= 0.25 && t.norm <= 0.75 ? (t.rising ? ' and rising' : ' and falling') : ''}`);
  const PREF = { low: 'low', lowmid: 'low to mid', mid: 'mid', midhigh: 'mid to high', high: 'high', all: 'any' };

  // One line per factor: the number, then what it means. This is the "facts at hand".
  function factorText(f, spot) {
    switch (f.key) {
      case 'swell': {
        if (f.open < 0.1) return { v: 'No swell', d: 'Nothing running.' };
        return { v: `${len(f.open)} ${cmp(f.dir)} @ ${Math.round(f.per)}${NB}s`, d: f.offBy == null ? '' : `${f.offBy}° off this spot's best angle (${cmp(f.ideal)}). ${Math.round(f.reach * 100)}% of it gets in here.` };
      }
      case 'size': {
        const L = S.limits;
        const rule = `Your sweet spot is ${len(L.idealLow)} to ${len(L.idealHigh)}.`;
        if (f.surf < R().size.min) return { v: 'Flat', d: `${len(f.surf)} at the break. ${rule}` };
        if (f.state === 'bad' && f.surf > R().size.hardMax) return { v: `${len(f.surf)} at the break`, d: `Over your ${len(L.tooBig)} limit.` };
        return { v: `${len(f.surf)} at the break`, d: rule };
      }
      case 'wind': return { v: windWords(f), d: f.sheltered ? 'The headland blocks most of this wind.' : f.cat === 'offshore' ? 'Wind holding the face up.' : f.cat === 'glassy' ? 'Smooth surface.' : f.cat === 'cross' ? 'Side-on, some texture.' : 'Pushing against the waves.' };
      case 'period': return { v: `${Math.round(f.period)}${NB}s${f.chop > 0.12 ? ', choppy' : ''}`, d: f.period >= 10 ? 'Long gaps: clean, powerful waves.' : f.period >= 7 ? 'Medium period: decent shape.' : 'Short period: weak, mushy waves.' };
      case 'tide': return f.ignored ? { v: 'Not counted', d: S.limits.tide === 'ignore' ? 'You set tide to be ignored.' : 'Works at any tide.' }
        : { v: tideWords(f.tide), d: `This spot likes ${PREF[f.pref]} tide.` };
    }
  }

  // The single sentence that says what is holding an hour back.
  function limiterLine(r) {
    const t = limiterCore(r);
    return r.limiter && r.rating >= 4 && !r.flag ? 'Only catch: ' + t.charAt(0).toLowerCase() + t.slice(1) : t;
  }
  function limiterCore(r) {
    const f = (k) => r.factors.find((x) => x.key === k);
    if (!r.limiter) return 'Swell, wind and tide all line up.';
    switch (r.limiter) {
      case 'size': return r.flag === 'big' ? `Too big for you: ${len(r.surf)} at the break.` : r.flag === 'flat' ? `Too small: ${len(r.surf)} at the break.`
        : r.surf > S.limits.idealHigh ? `A bit big: ${len(r.surf)}, your sweet spot tops out at ${len(S.limits.idealHigh)}.` : `A bit small: ${len(r.surf)}, your sweet spot starts at ${len(S.limits.idealLow)}.`;
      case 'swell': return `The swell is not reaching the beach: ${len(f('swell').open)} ${cmp(f('swell').dir)} is ${f('swell').offBy}° off this spot's best angle.`;
      case 'wind': return `Wind is the problem: ${windWords(f('wind'))}.`;
      case 'period': return `Weak, short-period swell: ${Math.round(r.period)}${NB}s.`;
      case 'tide': return `Tide is wrong: ${tideWords(f('tide').tide)}, this spot likes ${PREF[f('tide').pref]}.`;
    }
    return '';
  }

  const ratingWord = (r) => E.label(r, C.rating);
  const ratingClass = (r) => (r.flag === 'big' ? 'big' : r.flag === 'flat' ? 'flat' : 'r' + r.rating);
  const chip = (r) => `<span class="chip ${ratingClass(r)}">${ratingWord(r)}</span>`;
  const dots = (r) => `<span class="dots" aria-hidden="true">${r.factors.map((f) => `<i class="${f.state}" title="${f.label}"></i>`).join('')}</span>`;
  const dot = (state) => `<i class="d ${state}"></i>`;

  /* ---------------- State ---------------- */
  let model = null, loaded = null, sources = {}, safety = null, live = null, loadError = null;
  const ui = { date: null, block: null, sort: 'best', open: null, showBad: false, oDay: null };

  /* ---------------- Loading ---------------- */
  let busy = false;
  async function refresh(force) {
    if (busy) return;
    busy = true; paintFresh();
    try {
      loaded = await D.load({ force });
      sources = loaded.sources || {};
      loadError = null;
      model = D.build(loaded.raw);
      D.rateAll(model, S.limits);
      if (!ui.block) ui.block = D.currentBlock(model);
      const days = D.dayList(model, 16);
      if (!ui.date || !days.includes(ui.date)) ui.date = days[0];
    } catch (e) {
      loadError = String(e && e.message || e);
    }
    busy = false;
    // A failed download only blanks that file; a drawing error is not swallowed here (it used to wipe the data silently).
    D.fetchLive().then((j) => { live = j; }, () => { live = null; }).then(() => { if (route().name === 'today') render(); });
    D.fetchSafety().then((j) => { safety = j; }, () => { safety = null; }).then(() => { if (route().name !== 'settings') render(); });
    render();
  }

  /* ---------------- Router ---------------- */
  const route = () => {
    const h = location.hash.replace(/^#\/?/, '');
    const [name, arg] = h.split('/');
    if (name === 'spot' && D.spotById(arg)) return { name: 'spot', id: arg };
    if (name === 'outlook' || name === 'settings') return { name };
    return { name: 'today' };
  };
  const go = (path) => { if (location.hash === path) { render(); window.scrollTo(0, 0); } else location.hash = path; }; // same address fires no change event

  function render() {
    const rt = route();
    document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-current', String(t.dataset.tab === rt.name || (rt.name === 'spot' && t.dataset.tab === 'today'))));
    const app = $('#app');
    if (!model) { app.innerHTML = loadError ? errorView() : skeleton(); paintFresh(); return; }
    const stripX = ($('.ostrip') || {}).scrollLeft || 0; // keep the Outlook day strip where it was swiped to
    app.innerHTML = rt.name === 'today' ? todayView() : rt.name === 'spot' ? spotView(rt.id) : rt.name === 'outlook' ? outlookView() : settingsView();
    if ($('.ostrip')) $('.ostrip').scrollLeft = stripX;
    paintFresh();
  }

  /* ---------------- Freshness ---------------- */
  const SRC_NAMES = { marine: 'Waves (Open-Meteo)', wind: 'Wind (Open-Meteo)', ext: 'Second-opinion models', tides: 'Tides (Maritime Safety Queensland)', buoys: 'Wave buoys (Queensland Government)' };
  function freshness() {
    if (busy) return { cls: 'busy', text: 'Updating…' };
    if (!model) return { cls: 'bad', text: 'No data' };
    const vals = Object.values(sources);
    const failed = vals.some((s) => s.state === 'failed'), stale = vals.some((s) => s.state === 'stale');
    const fetched = Math.min(...vals.map((s) => s.fetched || Date.now()));
    const old = (Date.now() - fetched) / 60000 > 180;
    if (loaded && loaded.offline) return { cls: 'bad', text: `Offline, showing ${ago(fetched)}` };
    if (stale || old) return { cls: 'warn', text: `Some data old (${ago(fetched)})` };
    if (failed) return { cls: 'warn', text: 'Some sources failed' };
    return { cls: 'ok', text: `Updated ${clock(new Date(Math.max(...vals.map((s) => s.fetched || 0)) + 10 * 3600e3).toISOString().slice(0, 16))}` };
  }
  function paintFresh() {
    const f = freshness(), el = $('#fresh');
    if (!el) return;
    el.className = 'fresh ' + f.cls; el.querySelector('span').textContent = f.text;
    $('#refresh').setAttribute('aria-busy', String(busy));
  }

  /* ---------------- Today ---------------- */
  function pickBest(date, block) {
    const slots = visibleSpots(model).map((sp) => D.slotFor(model, sp, date, block)).filter(Boolean);
    slots.sort((a, b) => b.best.r.score - a.best.r.score);
    return slots;
  }

  function dayStrip(days, withBlocks = true) {
    return `<div class="days" role="tablist" aria-label="Day">${days.map((d) => `<button role="tab" aria-selected="${d === ui.date}" data-date="${d}"><b>${dayName(d)}</b><small>${wdOf(d)} ${dm(d)}</small></button>`).join('')}</div>${withBlocks ? blockSeg() : ''}`;
  }
  const blockSeg = () => `<div class="seg" role="tablist" aria-label="Time of day">${D.BLOCKS.map((b) => `<button role="tab" aria-selected="${b.id === ui.block}" data-block="${b.id}">${b.name}<small>${b.range}</small></button>`).join('')}</div>`;

  function patrolNote(id, date, hour) {
    const sp = safety && safety.spots && safety.spots[id];
    const w = sp && sp.week && sp.week.find((x) => x.d === date);
    if (!w) return null;
    // A day with no times means no patrol that day (some beaches are never patrolled).
    if (!w.s || !w.e) return { patrolled: false, text: sp.week.some((x) => x.s) ? 'No patrol on this day' : 'No lifeguard patrol at this beach', hazard: sp.hazard };
    const startH = +w.s.slice(0, 2) + +w.s.slice(3) / 60, endH = +w.e.slice(0, 2) + +w.e.slice(3) / 60;
    const clk = (t) => clock(`2000-01-01T${t}`);
    return { patrolled: hour >= startH && hour < endH, text: `Patrolled ${clk(w.s)} to ${clk(w.e)}`, hazard: sp.hazard };
  }

  function verdictCard(slots, days) {
    if (!slots.length) {
      return `<section class="verdict skip"><div class="eyebrow">${dayName(ui.date)} · ${blockName()}</div><div class="word">No data</div><p class="line">This part of the day is over or not in the forecast. Pick another day or time above.</p></section>`;
    }
    const top = slots[0], r = top.best.r, v = E.verdict(r, C.ui.verdict);
    const conf = E.confidence(top.hrs, Math.max(0, D.leadDays(ui.date)), C.confidence);
    const hr = hourLbl(top.best.hour);
    const pat = patrolNote(top.sp.spot.id, ui.date, top.best.hour);
    const word = v === 'go' ? 'Go' : v === 'maybe' ? 'Maybe' : 'Skip';
    const best = v === 'skip' ? 'Least bad' : 'Best pick';
    const facts = `${len(r.surf)} at ${Math.round(r.period)}${NB}s, ${windWords(r.factors[2])}, ${tideWords(top.best.tide)} tide`;
    const others = slots.slice(1).filter((s) => s.best.r.rating >= 2 && !s.best.r.flag && s.best.r.rating >= r.rating - 1).slice(0, 2);
    return `<section class="verdict ${v}">
      <div class="eyebrow">${best} · ${dayName(ui.date)} · ${blockName()}</div>
      <div class="word">${word}</div>
      <h2 class="pick"><a href="#/spot/${top.sp.spot.id}">${esc(niceName(top.sp.spot))}</a> around ${hr}</h2>
      <p class="facts">${facts}</p>
      <p class="line ${r.limiter ? 'held' : 'clear'}">${esc(limiterLine(r))}</p>
      ${pat && !pat.patrolled ? `<p class="warn-line">Not patrolled at ${hr}. ${esc(pat.text)}.</p>` : ''}
      <div class="row-meta"><span class="conf l${conf.level}" title="${esc(conf.note)}"><i></i><i></i><i></i></span><span>${conf.word} confidence: ${esc(conf.note)}</span></div>
      ${others.length ? `<p class="also">Also worth a look: ${others.map((o) => `<a href="#/spot/${o.sp.spot.id}">${esc(o.sp.spot.short)}</a> (${hourLbl(o.best.hour)})`).join(', ')}</p>` : ''}
    </section>`;
  }
  const blockName = () => D.BLOCKS.find((b) => b.id === ui.block).name;

  function conditions() {
    const cells = [];
    const L = D.lightOf(model, ui.date);
    if (L.rise) cells.push({ k: 'First light', v: clock(new Date(L.first * 60000).toISOString().slice(0, 16)), s: `Sunrise ${clock(L.rise)}` });
    const tides = D.tidesOn(model, ui.date).filter((e) => +e.t.slice(11, 13) >= 3 && +e.t.slice(11, 13) <= 20);
    if (tides.length) cells.push({ k: 'Tide', v: tides.slice(0, 3).map((e) => `${e.hi ? 'H' : 'L'} ${clock(e.t)}`).join('<br>'), s: `${len(Math.min(...tides.map((e) => e.h)))} to ${len(Math.max(...tides.map((e) => e.h)))}` });
    if (ui.date === today()) {
      const bs = loaded && loaded.raw.buoys, bu = bs && bs.Mooloolaba && bs.Mooloolaba[bs.Mooloolaba.length - 1];
      if (bu) {
        const fc = model.buoyFc[0] && model.buoyFc[0].time ? model.buoyFc[0].wave_height[model.buoyFc[0].time.indexOf(D.nowStr().slice(0, 13) + ':00')] : null;
        cells.push({ k: 'Buoy now', v: `${len(bu.hs)} @ ${Math.round(bu.tp)}${NB}s`, s: `Mooloolaba, ${agoStr(bu.t)}${fc != null ? `. Forecast said ${len(fc)}` : ''}`, old: D.toMin(D.nowStr()) - D.toMin(bu.t) > 180 }); // the Queensland buoy feed normally runs 1.5 to 2 h behind
        const sst = Object.values(bs).map((a) => a[a.length - 1]).find((r) => r && r.sst != null);
        if (sst) cells.push({ k: 'Water', v: sst.sst.toFixed(1) + NB + '°C', s: sst.sst >= 24 ? 'Boardies' : sst.sst >= 21 ? 'Springsuit if you feel the cold' : 'Wetsuit' });
      }
      const st = live && live.wind && live.wind['94569'], ob = st && st.obs && st.obs[0];
      if (ob) cells.push({ k: 'Wind now', v: `${cmp(ob.deg)} ${Math.round(ob.kmh)}${NB}km/h`, s: `${st.name}, ${agoStr(ob.t)}`, old: D.toMin(D.nowStr()) - D.toMin(ob.t) > 60 });
    }
    return cells.length ? `<section class="conds">${cells.map((c) => `<div class="cond${c.old ? ' old' : ''}"><small>${c.k}</small><b>${c.v}</b><span>${c.old ? 'Old reading. ' : ''}${c.s}</span></div>`).join('')}</section>` : '';
  }

  function spotRow(slot) {
    const sp = slot.sp.spot, r = slot.best.r, open = ui.open === sp.id;
    const wf = r.factors[2];
    return `<li class="spot ${ratingClass(r)}${open ? ' open' : ''}">
      <button class="spot-head" data-open="${sp.id}" aria-expanded="${open}">
        ${chip(r)}
        <span class="name"><b>${esc(niceName(sp))}</b><small>${len(r.surf)} · ${Math.round(r.period)}${NB}s · ${r.flag ? (r.flag === 'flat' ? 'flat' : 'too big') : windWords(wf)} · ${hourLbl(slot.best.hour)}</small></span>
        ${dots(r)}
      </button>
      ${open ? spotDetail(slot) : ''}
    </li>`;
  }

  function spotDetail(slot) {
    const sp = slot.sp.spot, r = slot.best.r;
    const pat = patrolNote(sp.id, ui.date, slot.best.hour);
    return `<div class="detail">
      <p class="why ${r.limiter ? 'held' : 'clear'}">${esc(limiterLine(r))} <small>(best hour: ${hourLbl(slot.best.hour)})</small></p>
      <ul class="facts-list">${r.factors.map((f) => { const t = factorText(f, sp); return `<li>${dot(f.state)}<span class="fl">${f.label}</span><span class="fv"><b>${t.v}</b><small>${esc(t.d)}</small></span></li>`; }).join('')}</ul>
      ${pat ? `<p class="patrol ${pat.patrolled ? '' : 'no'}">${pat.patrolled ? 'Patrolled at this hour. ' : 'Not patrolled at this hour. '}${esc(pat.text)}.</p>` : ''}
      <a class="btn" href="#/spot/${sp.id}">Open ${esc(sp.short)}: hour by hour</a>
    </div>`;
  }

  function todayView() {
    const days = D.dayList(model, 7);
    const slots = pickBest(ui.date, ui.block);
    const good = slots.filter((s) => s.best.r.rating >= 2 && !s.best.r.flag);
    const bad = slots.filter((s) => !(s.best.r.rating >= 2 && !s.best.r.flag));
    let list;
    if (ui.sort === 'coast') {
      list = `<ul class="spots">${slots.slice().sort((a, b) => b.sp.spot.lat - a.sp.spot.lat).map(spotRow).join('')}</ul>`;
    } else {
      list = `<ul class="spots">${good.map(spotRow).join('')}</ul>`
        + (bad.length ? `<button class="more" data-showbad="1" aria-expanded="${ui.showBad}">${ui.showBad ? 'Hide' : 'Show'} ${bad.length} not worth it (flat, too big, poor)</button>${ui.showBad ? `<ul class="spots dim">${bad.map(spotRow).join('')}</ul>` : ''}` : '');
      if (!good.length) list = `<p class="empty">Nothing rates Fair or better right now.</p>` + (bad.length ? list : '');
    }
    return `${notices()}${dayStrip(days)}${verdictCard(slots, days)}${conditions()}
      <div class="list-head"><h3>Your spots <small>${slots.length}</small></h3>
        <div class="seg small" role="tablist" aria-label="Sort"><button role="tab" aria-selected="${ui.sort === 'best'}" data-sort="best">Best first</button><button role="tab" aria-selected="${ui.sort === 'coast'}" data-sort="coast">By coast</button></div></div>
      ${list}
      <p class="foot">Ratings are for a longboarder: sweet spot ${len(S.limits.idealLow)} to ${len(S.limits.idealHigh)}, too big over ${len(S.limits.tooBig)}. <a href="#/settings">Change your limits</a>.</p>`;
  }

  // Anything the person needs to know about the data before trusting the numbers.
  function notices() {
    const out = [];
    const bad = Object.entries(sources).filter(([, s]) => s.state !== 'ok');
    if (loaded && loaded.offline) out.push(`You are offline. These numbers are ${ago(Math.min(...Object.values(sources).map((s) => s.fetched || Date.now())))} old.`);
    else for (const [k, s] of bad) out.push(`${SRC_NAMES[k] || k}: ${s.state === 'stale' ? 'could not update, showing old data' : 'unavailable'}.` + (k === 'tides' ? ' Tide is estimated from modelled sea level.' : k === 'ext' ? ' Confidence is less reliable.' : ''));
    if (live && live.updated && D.toMin(D.nowStr()) - D.toMin(live.updated) > 180) out.push('Live wind readings have stopped updating (over 3 hours old).');
    return out.length ? `<div class="notice" role="status">${out.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : '';
  }

  /* ---------------- Spot page ---------------- */
  function spotView(id) {
    const sp = model.spots.find((x) => x.spot.id === id), spot = sp.spot;
    const days = D.dayList(model, 7);
    const date = ui.date;
    const hours = sp.hours.filter((h) => h.date === date && h.hour >= C.ui.detailFromHour && h.hour <= C.ui.detailToHour);
    const L = D.lightOf(model, date);
    const best = hours.length ? hours.reduce((a, b) => (b.r.score > a.r.score ? b : a)) : null;
    const guide = (window.DAWNIE_GUIDES || {})[id] || {};
    const sf = safety && safety.spots && safety.spots[id];
    const hz = sf && sf.hazard;
    const HZ = ['', 'Low', 'Moderate', 'Moderate', 'High', 'Very high'];
    const rows = hours.map((h) => {
      const r = h.r, dark = D.toMin(date) + h.hour * 60 < L.first || D.toMin(date) + h.hour * 60 > L.last;
      const f = r.factors;
      return `<tr class="${ratingClass(r)}${h === best ? ' best' : ''}${dark ? ' dark' : ''}">
        <th scope="row">${hourLbl(h.hour)}</th>
        <td>${chip(r)}</td>
        <td>${dot(f[1].state)}${len(r.surf)}<small>${Math.round(r.period)}${NB}s ${cmp(h.sw.d)}</small></td>
        <td>${dot(f[2].state)}${f[2].missing ? '-' : Math.round(f[2].speed) + NB + 'km/h'}<small>${f[2].cat === 'glassy' ? 'glassy' : cmp(f[2].dir) + ' ' + (f[2].cat === 'cross' ? 'cross-shore' : f[2].cat)}</small></td>
        <td>${f[4].ignored ? '' : dot(f[4].state)}${h.tide ? len(h.tide.h) : '-'}<small>${h.tide ? (h.tide.rising ? 'rising' : 'falling') : ''}</small></td>
      </tr>`;
    }).join('');
    return `<a class="back" href="#/today">&larr; Back</a>
      <header class="spot-title"><h1>${esc(spot.name)}</h1><p>${esc(spot.type === 'point' ? 'Point break' : spot.type === 'reef' ? 'Reef' : 'Beach break')} · faces ${cmp(spot.faces)} · best on ${cmp(spot.swell.ideal)} swell, ${cmp(spot.offshore)} wind, ${PREF[spot.tide]} tide</p></header>
      ${spot.note ? `<p class="note">${esc(spot.note)}</p>` : ''}
      ${dayStrip(days, false)}
      ${best ? `<p class="bestline">${hours.every((h) => h.r.flag === 'flat') ? '<b>Flat all day.</b>' : `Best hour: <b>${hourLbl(best.hour)}</b> ${chip(best.r)}`} <span class="bl">${esc(limiterLine(best.r))}</span></p>` : '<p class="empty">No forecast for this day.</p>'}
      <div class="tablewrap"><table class="hours"><thead><tr><th>Time</th><th>Rating</th><th>Surf</th><th>Wind</th><th>Tide</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="legend"><i class="d good"></i> good <i class="d ok"></i> so-so <i class="d bad"></i> bad. Shaded hours are before first light or after dusk. Sunrise ${L.rise ? clock(L.rise) : '-'}, first light ${clock(new Date(L.first * 60000).toISOString().slice(0, 16))}.</p>
      ${sf ? `<section class="card"><h3>Beach safety</h3><p>Hazard rating <b>${hz}/5 (${HZ[hz] || ''})</b>. ${(() => { const p = patrolNote(id, date, 12); return p ? esc(p.text) + '.' : 'No patrol times for this date.'; })()} ${sf.clubs && sf.clubs.length ? esc(sf.clubs.join(', ')) + '.' : 'No surf club here.'}</p>${sf.hazards && sf.hazards.length ? `<p>${sf.hazards.map(esc).join(', ')}.</p>` : ''}<a href="${esc(sf.url)}" rel="noopener">Beachsafe page</a></section>` : ''}
      ${guide.tip || guide.paddle ? `<section class="card"><h3>Spot guide</h3>${['paddle', 'hazards', 'crowd', 'access', 'tip'].filter((k) => guide[k]).map((k) => `<p><b>${{ paddle: 'Paddling out', hazards: 'Watch for', crowd: 'Crowd', access: 'Access', tip: 'Tip' }[k]}:</b> ${esc(guide[k])}</p>`).join('')}</section>` : ''}
      ${guide.cams && guide.cams.length ? `<section class="card"><h3>Surf cams</h3><p>${guide.cams.map((c) => `<a href="${esc(c.url)}" rel="noopener">${esc(c.name)}</a>`).join('<br>')}</p><small>${esc(guide.camNote || '')}</small></section>` : ''}`;
  }

  /* ---------------- Outlook ---------------- */
  function outlookView() {
    const days = D.dayList(model, 16);
    // For each day: the best spot in each of Dawn, Midday and Arvo, and the best of the three.
    const info = days.map((d) => {
      const blocks = D.BLOCKS.map((b) => { const slots = pickBest(d, b.id); return { b, top: slots[0] || null, slots }; });
      const have = blocks.filter((x) => x.top);
      const best = have.length ? have.reduce((a, x) => (x.top.best.r.score > a.top.best.r.score ? x : a)) : null;
      return { d, blocks, best, trend: D.leadDays(d) >= 7 };
    }).filter((x) => x.best);
    if (!info.length) return '<h1 class="h">Outlook</h1><p class="empty">No forecast yet.</p>';
    if (!ui.oDay || !info.some((x) => x.d === ui.oDay)) ui.oDay = info[0].d;
    const cls = (top) => (top ? ratingClass(top.best.r) : 'none');
    const firstTrend = info.findIndex((x) => x.trend);
    const col = (x, i) => `${i === firstTrend ? '<span class="ostrip-gap" aria-hidden="true"></span>' : ''}<button role="tab" class="oday${x.trend ? ' trend' : ''}" aria-selected="${x.d === ui.oDay}" data-oday="${x.d}" aria-label="${dayName(x.d)} ${dm(x.d)}: best ${ratingWord(x.best.top.best.r)}">
        <small>${dayName(x.d) === 'Today' ? 'Today' : wdOf(x.d)}</small><b>${+x.d.slice(8, 10)}</b>
        <span class="otile ${cls(x.best.top)}"></span>
        <span class="otri">${x.blocks.map((k) => `<i class="${cls(k.top)}${k === x.best ? ' top' : ''}"></i>`).join('')}</span></button>`;
    const sel = info.find((x) => x.d === ui.oDay);
    const blockRow = (k) => {
      if (!k.top) return `<li><div class="orow2 off"><span class="chip none">-</span><span class="ow"><b>${k.b.name}</b><small>${sel.d === today() ? 'Over for today' : 'Not in the forecast'}</small></span></div></li>`;
      const r = k.top.best.r, conf = E.confidence(k.top.hrs, Math.max(0, D.leadDays(sel.d)), C.confidence);
      const n = k.slots.filter((s) => s.best.r.rating >= 3 && !s.best.r.flag).length;
      return `<li><button class="orow2${k === sel.best ? ' best' : ''}" data-goblock="${sel.d}|${k.b.id}">${chip(r)}
        <span class="ow"><b>${k.b.name}${k === sel.best ? ' <em>Best</em>' : ''}</b><small>${esc(k.top.sp.spot.short)} ${hourLbl(k.top.best.hour)} · ${len(r.surf)} · ${Math.round(r.period)}${NB}s · ${r.flag ? (r.flag === 'flat' ? 'flat' : 'too big') : windWords(r.factors[2])}</small></span>
        <span class="oc"><span class="conf l${conf.level}" title="${conf.word} confidence"><i></i><i></i><i></i></span><small>${n ? `${n} spot${n > 1 ? 's' : ''} good` : 'none good'}</small></span></button></li>`;
    };
    const legend = [['r5', 'Epic'], ['r4', 'Great'], ['r3', 'Good'], ['r2', 'Fair'], ['r1', 'Poor'], ['flat', 'Flat'], ['big', 'Too big']]
      .map(([c, w]) => `<span><i class="${c}"></i>${w}</span>`).join('');
    return `<h1 class="h">Outlook</h1><p class="sub">Best surf each day across your spots. Tap a day to see dawn, midday and arvo.</p>
      <div class="ostrip" role="tablist" aria-label="Day">${info.map(col).join('')}</div>
      <p class="olegend">${legend}</p>
      ${firstTrend > 0 ? `<p class="ohint">Swipe for days ${firstTrend + 1} to ${info.length}. Those are a rough trend only.</p>` : ''}
      <section class="card odetail">
        <h2>${dayName(sel.d)}${dayName(sel.d) === wdOf(sel.d) ? '' : ' ' + wdOf(sel.d)} ${dm(sel.d)}</h2>
        <p class="sub">Best: <b>${sel.best.b.name}</b>, ${esc(niceName(sel.best.top.sp.spot))} around ${hourLbl(sel.best.top.best.hour)}.${sel.trend ? ' Trend only, low confidence this far out.' : ''}</p>
        <ul class="oblocks">${sel.blocks.map(blockRow).join('')}</ul>
        <p class="ohint">Tap a time to see every spot.</p>
      </section>`;
  }

  /* ---------------- Settings ---------------- */
  function slider(key, label, min, max, step, help) {
    return `<label class="slider"><span><b>${label}</b><output data-out="${key}">${len(S.limits[key])}</output></span><input type="range" data-limit="${key}" min="${min}" max="${max}" step="${step}" value="${S.limits[key]}"><small>${help}</small></label>`;
  }
  function settingsView() {
    const L = S.limits;
    const hide = D.SPOTS.map((s) => `<label class="check"><input type="checkbox" data-spot="${s.id}" ${S.hidden.has(s.id) ? '' : 'checked'}> ${esc(s.name)}</label>`).join('');
    const srcs = Object.entries(SRC_NAMES).map(([k, n]) => { const s = sources[k] || { state: 'failed' }; return `<li>${dot(s.state === 'ok' ? 'good' : s.state === 'stale' ? 'ok' : 'bad')}<span>${n}</span><small>${s.state === 'ok' ? 'updated ' + ago(s.fetched) : s.state === 'stale' ? 'old, last good ' + ago(s.fetched) : 'unavailable'}</small></li>`; }).join('');
    const lv = live && live.updated ? `<li>${dot(D.toMin(D.nowStr()) - D.toMin(live.updated) > 180 ? 'bad' : 'good')}<span>Live wind (Bureau of Meteorology)</span><small>updated ${agoStr(live.updated)}</small></li>` : `<li>${dot('bad')}<span>Live wind (Bureau of Meteorology)</span><small>unavailable</small></li>`;
    return `<h1 class="h">Settings</h1>
      <section class="card"><h3>Your limits</h3><p class="sub">Ratings are built around these. Change them as you improve. Wave sizes are at the break, not open ocean.</p>
        ${slider('flatBelow', 'Flat below', 0.1, 0.6, 0.05, 'Smaller than this is not worth paddling out for.')}
        ${slider('idealLow', 'Sweet spot starts', 0.2, 1.2, 0.05, 'Bottom of the size you enjoy most.')}
        ${slider('idealHigh', 'Sweet spot ends', 0.4, 2.0, 0.05, 'Top of the size you enjoy most.')}
        ${slider('tooBig', 'Too big above', 0.8, 3.0, 0.1, 'Anything over this is a Skip.')}
        <label class="slider"><span><b>Onshore wind blowout</b><output data-out="maxOnshore">${L.maxOnshore} km/h</output></span><input type="range" data-limit="maxOnshore" min="8" max="35" step="1" value="${L.maxOnshore}"><small>Onshore wind at this speed counts as blown out.</small></label>
        <div class="field"><b>Tide</b><div class="seg small" role="radiogroup"><button role="radio" aria-checked="${L.tide === 'spot'}" data-tide="spot">Use each spot's best tide</button><button role="radio" aria-checked="${L.tide === 'ignore'}" data-tide="ignore">Ignore tide</button></div></div>
        <div class="field"><b>Units</b><div class="seg small" role="radiogroup"><button role="radio" aria-checked="${S.units === 'm'}" data-units="m">Metres</button><button role="radio" aria-checked="${S.units === 'ft'}" data-units="ft">Feet</button></div></div>
        <button class="btn ghost" data-reset="1">Reset limits to defaults</button></section>
      <section class="card"><h3>Your spots</h3><p class="sub">Caloundra to Hells Gates, Noosa. Untick any you never surf.</p><div class="checks">${hide}</div></section>
      <section class="card"><h3>Data</h3><ul class="srcs">${srcs}${lv}</ul><p class="sub">Free public sources, no accounts. Times are Brisbane time. Forecasts are model output: check the cams and the beach.</p><button class="btn" data-force="1">Refresh now</button></section>`;
  }

  /* ---------------- Misc views ---------------- */
  const skeleton = () => `<div class="skel"><div class="sk w1"></div><div class="sk w2"></div><div class="sk w3"></div><div class="sk w3"></div><div class="sk w3"></div></div>`;
  const errorView = () => `<section class="card err"><h2>Could not load the forecast</h2><p>${esc(loadError)}</p><p>This usually means no signal. Your last saved forecast will appear here once a connection works.</p><button class="btn" data-force="1">Try again</button></section>`;

  /* ---------------- Events ---------------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    const d = t.dataset;
    if (d.date) { ui.date = d.date; ui.open = null; render(); }
    else if (d.block) { ui.block = d.block; ui.open = null; render(); }
    else if (d.sort) { ui.sort = d.sort; render(); }
    else if (d.open) { ui.open = ui.open === d.open ? null : d.open; render(); }
    else if (d.showbad) { ui.showBad = !ui.showBad; render(); }
    else if (d.oday) { ui.oDay = d.oday; render(); }
    else if (d.goblock) { const [dt, bl] = d.goblock.split('|'); ui.date = dt; ui.block = bl; ui.open = null; go('#/today'); }
    else if (d.goto) { ui.date = d.goto; ui.open = null; go('#/today'); }
    else if (d.tide) { S.limits.tide = d.tide; applyLimits(); }
    else if (d.units) { S.units = d.units; S.save(); render(); }
    else if (d.reset) { S.limits = { ...E.DEFAULT_LIMITS }; applyLimits(); }
    else if (d.force) refresh(true);
    else if (t.id === 'refresh') refresh(true);
    else if (t.id === 'fresh') go('#/settings');
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.limit) {
      const k = el.dataset.limit; S.limits[k] = +el.value;
      // keep the sweet spot and the limits in order
      if (k === 'idealLow' && S.limits.idealHigh < S.limits.idealLow + 0.1) S.limits.idealHigh = +(S.limits.idealLow + 0.1).toFixed(2);
      if (k === 'idealHigh' && S.limits.idealLow > S.limits.idealHigh - 0.1) S.limits.idealLow = +(S.limits.idealHigh - 0.1).toFixed(2);
      if (k === 'tooBig' && S.limits.tooBig < S.limits.idealHigh + 0.1) S.limits.tooBig = +(S.limits.idealHigh + 0.1).toFixed(2);
      const o = $(`[data-out="${k}"]`); if (o) o.textContent = k === 'maxOnshore' ? el.value + ' km/h' : len(+el.value);
    }
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.limit) applyLimits();
    else if (el.dataset.spot) { el.checked ? S.hidden.delete(el.dataset.spot) : S.hidden.add(el.dataset.spot); S.save(); }
  });
  function applyLimits() { S.save(); if (model) D.rateAll(model, S.limits); const y = window.scrollY; render(); window.scrollTo(0, y); }

  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded && (Date.now() - Math.min(...Object.values(sources).map((s) => s.fetched || 0))) / 60000 > C.ui.cacheMinutes) refresh(false); else paintFresh(); });
  window.addEventListener('online', () => refresh(true));
  setInterval(paintFresh, 60000);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
  refresh(false).then(() => { const s = $('#splash'); if (s) s.classList.add('is-out'); });
  setTimeout(() => { const s = $('#splash'); if (s) s.classList.add('is-out'); }, 4000);
  window.__cow = { ui, S, get model() { return model; } }; // for tests
})();
