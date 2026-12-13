// Run with:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
require('../config.js');
const E = require('../engine.js');
const C = window.DAWNIE;
const spot = (id) => C.spots.find((s) => s.id === id);
const R0 = E.withLimits(C.rating, {});
const hour = (o = {}) => ({
  sw: { h: 1.6, d: 85, p: 11 }, sw2: { h: 0, d: 0, p: 0 }, ww: { h: 0.1, d: 90 },
  wind: { s: 8, d: 180, g: 12 }, tide: { norm: 0.5, rising: true }, ...o,
});

test('clean E-NE groundswell, light offshore: First Point rates Good or better', () => {
  const r = E.rate(R0, spot('first-point'), hour());
  assert.ok(r.rating >= 3, `rating ${r.rating} score ${r.score}`);
  assert.equal(r.flag, null);
  assert.equal(E.verdict(r), 'go');
});

test('no swell is Flat and Skip', () => {
  const r = E.rate(R0, spot('alex'), hour({ sw: { h: 0.1, d: 120, p: 6 }, ww: { h: 0, d: 0 } }));
  assert.equal(r.flag, 'flat');
  assert.equal(E.verdict(r), 'skip');
  assert.equal(E.label(r, C.rating), 'Flat');
});

test('huge swell is Too big, rating 1, size is the limiter', () => {
  const r = E.rate(R0, spot('kings'), hour({ sw: { h: 3.5, d: 140, p: 12 } }));
  assert.equal(r.flag, 'big');
  assert.equal(r.rating, 1);
  assert.equal(r.limiter, 'size');
});

test('strong onshore wind makes wind the limiter and the hour Poor', () => {
  const r = E.rate(R0, spot('kings'), hour({ sw: { h: 1.0, d: 140, p: 10 }, wind: { s: 32, d: 135, g: 42 } }));
  assert.equal(r.limiter, 'wind');
  assert.equal(r.rating, 1);
  assert.equal(r.factors.find((f) => f.key === 'wind').state, 'bad');
});

test('more onshore wind never improves the score', () => {
  const s = spot('kings');
  let prev = Infinity;
  for (const v of [0, 6, 10, 14, 18, 22, 30]) {
    const r = E.rate(R0, s, hour({ sw: { h: 1.0, d: 140, p: 10 }, wind: { s: v, d: 135, g: v } }));
    assert.ok(r.score <= prev + 1e-9, `speed ${v}`);
    prev = r.score;
  }
});

test('raising your Too big limit stops a 1.9 m break being flagged', () => {
  const h = hour({ sw: { h: 2.6, d: 140, p: 11 } });
  const before = E.rate(R0, spot('kings'), h);
  const after = E.rate(E.withLimits(C.rating, { tooBig: 2.6 }), spot('kings'), h);
  assert.equal(before.flag, 'big');
  assert.notEqual(after.flag, 'big');
});

test('tide ignore removes tide as a cost at a tide-fussy spot', () => {
  const s = spot('boiling-pot');
  assert.equal(s.tide, 'mid');
  const h = hour({ tide: { norm: 0.0, rising: false } });
  const withTide = E.rate(R0, s, h), ignored = E.rate(E.withLimits(C.rating, { tide: 'ignore' }), s, h);
  assert.ok(ignored.score > withTide.score);
  assert.equal(ignored.factors.find((f) => f.key === 'tide').ignored, true);
});

test('swell from the wrong direction is flagged as a swell problem, not a size problem', () => {
  // big NE swell at a south-east facing beach: lots of open-ocean swell, little reaches the beach
  const r = E.rate(R0, spot('happys'), hour({ sw: { h: 1.6, d: 20, p: 9 } }));
  assert.equal(r.flag, 'flat');
  assert.equal(r.limiter, 'swell');
});

test('missing wind data is neutral, never glassy', () => {
  const r = E.rate(R0, spot('alex'), hour({ wind: { s: null, d: null, g: null } }));
  assert.equal(r.wI.missing, true);
  assert.notEqual(r.wI.cat, 'glassy');
});

test('every factor carries a state and the five keys are always present', () => {
  const r = E.rate(R0, spot('moffat'), hour());
  assert.deepEqual(r.factors.map((f) => f.key), ['swell', 'size', 'wind', 'period', 'tide']);
  for (const f of r.factors) assert.ok(['good', 'ok', 'bad'].includes(f.state));
});

test('config: every spot has what the engine needs', () => {
  for (const s of C.spots) {
    for (const k of ['id', 'name', 'lat', 'lon', 'offshore', 'sizeFactor', 'tide', ...(s.mine ? ['tidePort'] : [])]) assert.ok(s[k] != null, `${s.id} missing ${k}`);
    assert.ok(s.swell && typeof s.swell.ideal === 'number' && typeof s.swell.spread === 'number', `${s.id} swell`);
    assert.ok(['low', 'lowmid', 'mid', 'midhigh', 'high', 'all'].includes(s.tide), `${s.id} tide`);
  }
  const ids = C.spots.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate spot ids');
});

test('config: "my spots" runs Caloundra to Hells Gates Noosa and nothing else', () => {
  const mine = C.spots.filter((s) => s.mine);
  assert.ok(mine.every((s) => s.region === 'sc'));
  assert.ok(mine.every((s) => s.lat < -26.37 && s.lat > -26.83), 'inside the Caloundra to Noosa latitude band');
  assert.ok(!mine.some((s) => ['teewah', 'noosa-north-shore'].includes(s.id)));
  assert.ok(mine.some((s) => s.id === 'wickham-point') && mine.some((s) => s.id === 'alexandria-bay'));
});

test('confidence falls with lead time and with model disagreement', () => {
  const K = C.confidence;
  const agree = [{ ens: { wave: [1, 1.02, 1.01], ws: [10, 11, 10], wd: [200, 205, 198] } }];
  const split = [{ ens: { wave: [0.6, 1.4, 1.0], ws: [8, 22, 12], wd: [200, 40, 120] } }];
  assert.ok(E.confidence(agree, 0, K).score > E.confidence(split, 0, K).score);
  assert.ok(E.confidence(agree, 0, K).score > E.confidence(agree, 12, K).score);
});

test('confidence note never contradicts the level', () => {
  const K = C.confidence;
  // swell models split, wind models agree: still High overall, so the note must not say "disagree"
  const waveOnly = [{ ens: { wave: [0.5, 0.9, 0.7], ws: [10, 11, 10], wd: [200, 205, 198] } }];
  const c = E.confidence(waveOnly, 0, K);
  if (c.level === 3) assert.ok(!/disagree/.test(c.note), c.note);
  for (const leadDays of [0, 3, 7, 12]) {
    const s = E.confidence([{ ens: { wave: [0.6, 1.4, 1.0], ws: [8, 22, 12], wd: [200, 40, 120] } }], leadDays, K);
    if (s.level === 3) assert.ok(!/disagree/.test(s.note), s.note);
  }
});

test('headland shelter softens only winds from the sheltered side', () => {
  const { shelter, ...alex } = spot('alex'); // Alex without its shelter, for comparison
  const sheltered = { ...alex, shelter: { from: 120, to: 175, factor: 0.6 } };
  assert.deepEqual(shelter, sheltered.shelter, 'Alex is configured with this shelter');
  const se = hour({ sw: { h: 1.2, d: 130, p: 9 }, wind: { s: 24, d: 135, g: 34 } });
  const a = E.rate(R0, alex, se), b = E.rate(R0, sheltered, se);
  assert.ok(b.score > a.score, `${a.score} -> ${b.score}`);
  assert.equal(b.factors[2].sheltered, true);
  const ne = hour({ sw: { h: 1.2, d: 130, p: 9 }, wind: { s: 24, d: 45, g: 34 } });
  assert.equal(E.rate(R0, sheltered, ne).score, E.rate(R0, alex, ne).score);
  assert.equal(E.rate(R0, alex, se).factors[2].sheltered, false);
});
