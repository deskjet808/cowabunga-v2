/* Cowabunga rating engine. Pure functions only: no page, no network, so it can be tested in Node.
   Input: a spot, one forecast hour, the rating rules (config.js) and your personal limits.
   Output: a score, a rating, five plain-English factors (each with a traffic light) and the one
   thing holding the hour back. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CowEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const angDiff = (a, b) => { const d = Math.abs((((a - b) % 360) + 360) % 360); return d > 180 ? 360 - d : d; };
  const interp = (pts, x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
    }
    return pts[pts.length - 1][1];
  };
  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const cmp = (d) => (d == null || isNaN(d) ? '-' : COMPASS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16]);

  /* Your personal limits. These override the size and wind thresholds in config.js. */
  const DEFAULT_LIMITS = {
    flatBelow: 0.3,      // m, below this it is flat
    idealLow: 0.4,       // m, bottom of your sweet spot
    idealHigh: 1.0,      // m, top of your sweet spot
    tooBig: 1.7,         // m, above this it is too big for you
    maxOnshore: 20,      // km/h, onshore wind at which it is blown out for you
    tide: 'spot',        // 'spot' = use each spot's preferred tide, 'ignore' = tide never counts against a spot
  };

  /* Rating rules with your limits laid over the top. */
  function withLimits(R, L) {
    L = { ...DEFAULT_LIMITS, ...(L || {}) };
    const hi = Math.max(L.idealHigh, L.idealLow + 0.1);
    const big = Math.max(L.tooBig, hi + 0.1);
    return {
      ...R,
      size: { min: L.flatBelow, idealLow: L.idealLow, idealHigh: hi, max: hi + (big - hi) * 0.4, hardMax: big },
      wind: { ...R.wind, onshoreBlownOut: L.maxOnshore, crossBlownOut: Math.round(L.maxOnshore * 1.4) },
      _tideMode: L.tide,
    };
  }

  function dirFactor(R, spot, d) {
    if (d == null) return 0.5;
    const diff = angDiff(d, spot.swell.ideal), s = spot.swell.spread, E = R.swellDir.edgeFactor;
    return diff <= s ? 1 - ((1 - E) * diff) / s : Math.max(0, E * (1 - (diff - s) / R.swellDir.fadeBeyond));
  }

  function sizeScore(R, x) {
    const S = R.size;
    return interp([[S.min * 0.5, 0], [S.min, 0.15], [S.idealLow, 1], [S.idealHigh, 1], [S.max, 0.65], [S.hardMax, 0.12], [S.hardMax + 0.5, 0]], x);
  }

  function windInfo(R, spot, w) {
    if (!w || w.s == null || w.d == null) return { cat: 'cross', sc: 0.5, light: false, missing: true };
    const W = R.wind, ang = angDiff(w.d, spot.offshore);
    // Headland shelter: wind from the spot's `shelter` arc (degrees, clockwise from..to) is blocked by
    // the headland, so it reaches the break at `factor` of its strength (gusts too).
    const sh = spot.shelter, sheltered = !!sh && angDiff(w.d, (sh.from + ((sh.to - sh.from + 360) % 360) / 2) % 360) <= ((sh.to - sh.from + 360) % 360) / 2;
    const s = sheltered ? w.s * sh.factor : w.s, g = sheltered && w.g != null ? w.g * sh.factor : w.g;
    const cat = s < W.glassy ? 'glassy' : ang <= W.offshoreMaxAngle ? 'offshore' : ang <= W.crossMaxAngle ? 'cross' : 'onshore';
    let sc;
    if (cat === 'glassy') sc = 1;
    else if (cat === 'offshore') sc = s <= W.offshoreTooStrong ? 1 : clamp(1 - (s - W.offshoreTooStrong) / 20, 0.4, 1);
    else if (cat === 'cross') sc = s <= W.light ? 0.92 : clamp(0.92 - ((s - W.light) / (W.crossBlownOut - W.light)) * 0.8, 0.06, 0.92);
    else { const L = W.lightOnshore; sc = s <= W.light ? L : clamp(L - ((s - W.light) / (W.onshoreBlownOut - W.light)) * (L - 0.05), 0.03, L); }
    if (g > W.gustPenaltyFrom) sc *= clamp(1 - (g - W.gustPenaltyFrom) / 60, 0.75, 1);
    return { cat, sc, light: s <= W.light, sheltered };
  }

  const STATE = (s) => (s >= 0.75 ? 'good' : s >= 0.45 ? 'ok' : 'bad');

  /* Rate one forecast hour at one spot. `R` must already have limits applied (withLimits). */
  function rate(R, spot, h) {
    const B = R.periodSizeBoost;
    const comps = [];
    for (const c of [h.sw, h.sw2]) {
      if (!(c && c.h > 0.05)) continue;
      let ex = dirFactor(R, spot, c.d);
      if (spot.type === 'point') {
        const P = R.pointWrap, f = clamp(((c.p || 8) - P.from) / P.range, P.floor, 1);
        ex *= 1 - (spot.wrap ?? 1) * (1 - f);
      }
      const boost = clamp(B.base + B.perSecond * (c.p || 8), B.lo, B.hi);
      comps.push({ ...c, ex, eff: c.h * ex * boost * spot.sizeFactor });
    }
    const ww = h.ww || {};
    const wwEff = (ww.h || 0) * dirFactor(R, spot, ww.d) * spot.sizeFactor * 0.6;
    let e2 = wwEff ** 2, pw = 0, pe = 0;
    for (const c of comps) { e2 += c.eff ** 2; pw += c.eff ** 2 * (c.p || 0); pe += c.eff ** 2; }
    const surf = Math.sqrt(e2);
    const period = pe > 0 ? pw / pe : (h.sw && h.sw.p) || 0;
    comps.sort((a, b) => b.eff - a.eff);
    const main = comps[0] || null;

    const sS = sizeScore(R, surf);
    const pS = interp(R.period, period);
    const wI = windInfo(R, spot, h.wind);
    const ratio = wwEff / Math.max(0.15, surf);
    const chop = clamp((ratio - R.chop.startRatio) / (R.chop.fullRatio - R.chop.startRatio), 0, 1) * R.chop.maxPenalty
      * (wI.cat === 'offshore' || wI.cat === 'glassy' || wI.sheltered ? 0.5 : 1);
    const tideOn = spot.tide !== 'all' && R._tideMode !== 'ignore';
    const tS = !tideOn ? 1 : !h.tide ? 0.5 : clamp(1 - Math.abs(h.tide.norm - R.tideTargets[spot.tide]) * 1.6, 0, 1);

    // The five parts that multiply into the score.
    const cSize = Math.pow(sS, R.weights.size);
    const cWind = Math.pow(wI.sc, R.weights.wind);
    const cPeriod = R.periodFloor + (1 - R.periodFloor) * pS;
    const cTide = R.tideFloor + (1 - R.tideFloor) * tS;
    const cChop = 1 - chop;
    let score = cSize * cWind * cPeriod * cTide * cChop;

    let rating = 1;
    R.thresholds.forEach((th, i) => { if (score >= th) rating = i + 2; });
    const tooBig = Math.min(R.size.hardMax, spot.maxSize || Infinity);
    let flag = surf < R.size.min ? 'flat' : surf > tooBig ? 'big' : null;
    if (flag === 'big') { score = Math.min(score, R.thresholds[0] - 0.01); rating = 1; }
    // waves are there but blown out: that is "Poor", not "Flat"
    // (only when the swell actually reaches the beach: a swell that cannot wrap in is flat whatever the wind does)
    if (flag === 'flat' && ((h.sw && h.sw.h) || 0) >= 0.5 && wI.cat === 'onshore' && main && main.ex >= 0.5) flag = null;

    const openH = (h.sw && h.sw.h) || 0;
    const reach = main ? main.ex : 0;

    const factors = [
      { key: 'swell', label: 'Swell', score: openH < 0.1 ? 0 : reach, state: STATE(openH < 0.1 ? 0 : reach),
        open: openH, dir: h.sw && h.sw.d, per: h.sw && h.sw.p, reach, ideal: spot.swell.ideal,
        offBy: main && main.d != null ? Math.round(angDiff(main.d, spot.swell.ideal)) : null },
      { key: 'size', label: 'Size', score: flag ? Math.min(sS, 0.2) : sS, state: flag ? 'bad' : STATE(sS), surf },
      { key: 'wind', label: 'Wind', score: wI.sc, state: STATE(wI.sc), cat: wI.cat, light: wI.light, sheltered: !!wI.sheltered,
        speed: h.wind ? h.wind.s : null, gust: h.wind ? h.wind.g : null, dir: h.wind ? h.wind.d : null, missing: !!wI.missing },
      { key: 'period', label: 'Period', score: pS * (1 - chop), state: STATE(pS * (1 - chop)), period, chop },
      { key: 'tide', label: 'Tide', score: tS, state: tideOn ? STATE(tS) : 'good', pref: spot.tide, ignored: !tideOn, tide: h.tide },
    ];

    // What is holding it back? The multiplied part that costs the most.
    const parts = [
      { key: 'size', c: cSize }, { key: 'wind', c: cWind }, { key: 'period', c: cPeriod }, { key: 'tide', c: cTide }, { key: 'chop', c: cChop },
    ].sort((a, b) => a.c - b.c);
    let limiter = parts[0].c >= 0.85 ? null : parts[0].key;
    if (limiter === 'size' && flag === 'flat' && openH >= 0.5 && reach < 0.5) limiter = 'swell';
    if (limiter === 'chop') limiter = 'wind';
    if (flag === 'big') limiter = 'size';

    return { surf, period, main, score, rating, flag, factors, limiter, wI, chop, tS };
  }

  const LABELS = ['Poor', 'Fair', 'Good', 'Great', 'Epic'];
  const label = (r, R) => (r.flag === 'flat' ? 'Flat' : r.flag === 'big' ? 'Too big' : (R && R.labels ? R.labels : LABELS)[r.rating - 1]);

  /* Go / Maybe / Skip for one hour. */
  function verdict(r, V) {
    V = V || { go: 3, maybe: 2 };
    if (r.flag) return 'skip';
    return r.rating >= V.go ? 'go' : r.rating >= V.maybe ? 'maybe' : 'skip';
  }

  /* How much to trust a morning: do the independent models agree, and how far out is it?
     `hrs` are the hours of that block; each has h.ens = { wave:[...], ws:[...], wd:[...] }. */
  function confidence(hrs, leadDays, K) {
    const lin = (v, [a, b]) => clamp((v - a) / (b - a), 0, 1);
    const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
    const dw = [], dwi = [];
    for (const h of hrs) {
      const e = h.ens;
      if (!e) continue;
      if (e.wave.length > 1) dw.push(lin((Math.max(...e.wave) - Math.min(...e.wave)) / Math.max(0.3, avg(e.wave)), K.waveSpread));
      if (e.ws.length > 1) {
        let d = lin(Math.max(...e.ws) - Math.min(...e.ws), K.windSpread);
        if (Math.max(...e.ws) > 8 && e.wd.length > 1) {
          let a = 0;
          for (const x of e.wd) for (const y of e.wd) a = Math.max(a, angDiff(x, y));
          d = Math.max(d, lin(a, K.windDirSpread));
        }
        dwi.push(d);
      }
    }
    const wave = avg(dw), wind = avg(dwi);
    const known = [wave, wind].filter((v) => v != null);
    const agree = known.length ? 1 - avg(known) * 0.85 : 0.85;
    const score = agree * interp(K.lead, leadDays);
    const level = score >= K.levels[0] ? 3 : score >= K.levels[1] ? 2 : 1;
    let note;
    if (!known.length) note = 'only one model available';
    // The note must never contradict the level: at High, a split is only "some doubt".
    else if ((wind || 0) > 0.45 && (wind || 0) >= (wave || 0)) note = level === 3 ? 'models mostly agree, some doubt on the wind' : 'models disagree on the wind';
    else if ((wave || 0) > 0.45) note = level === 3 ? 'models mostly agree, some doubt on swell size' : 'models disagree on swell size';
    else if (leadDays >= 7) note = 'models agree, but it is a long way out';
    else note = 'models agree';
    return { level, word: ['', 'Low', 'Medium', 'High'][level], note, score };
  }

  return { DEFAULT_LIMITS, withLimits, rate, label, verdict, confidence, cmp, clamp, angDiff, interp, dirFactor, windInfo, sizeScore };
});
