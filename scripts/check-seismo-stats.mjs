import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { computeGutenbergRichter, computeOmoriUtsu } from '../src/scripts/seismo-stats.js';
import { estimateLocalShake } from '../src/scripts/gmice.js';
import { createWaveSimulator } from '../src/scripts/wave-sim.js';
import { createEmscStream } from '../src/scripts/emsc-stream.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, '..');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runTest(name, fn) {
  try {
    const detail = fn();
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    console.error(`FAIL ${name}: ${err.message}`);
    process.exitCode = 1;
  }
}

// 1. Synthetic Gutenberg-Richter (b_true = 1.0, Mc = 4.0, N = 1000)
runTest('GR synthetic (b=1.0, Mc=4.0, N=1000)', () => {
  const rand = mulberry32(20260401);
  const bTrue = 1.0;
  const mcTrue = 4.0;
  const beta = bTrue * Math.LN10;
  const mags = [];

  for (let i = 0; i < 1000; i += 1) {
    const u = Math.max(1e-12, rand());
    // Binned around 0.1 starting from Mc - 0.05 so MAXC hits 4.0
    const m = mcTrue - 0.05 - Math.log(u) / beta;
    mags.push(Math.round(m * 10) / 10);
  }

  const res = computeGutenbergRichter(mags);
  assert.equal(res.valid, true, 'Expected synthetic GR to be valid');
  assert.ok(res.mc >= 3.9 && res.mc <= 4.1, `Expected Mc in [3.9, 4.1], got ${res.mc}`);
  assert.ok(res.b >= 0.88 && res.b <= 1.12, `Expected b in [0.88, 1.12], got ${res.b}`);
  assert.ok(Number.isFinite(res.sigmaB) && res.sigmaB > 0, 'Expected finite positive sigmaB');
  assert.ok(Number.isFinite(res.a), 'Expected finite a-value');
  return `N=${res.nTotal}, n>=Mc=${res.nAboveMc}, Mc=${res.mc.toFixed(1)}, b=${res.b.toFixed(3)} ± ${res.sigmaB.toFixed(3)}, a=${res.a.toFixed(2)}`;
});

// 2. Small-sample guards
runTest('GR & Omori small-sample guards', () => {
  const smallMags = [4.0, 4.1, 4.2, 4.3, 4.5, 4.7, 5.0, 4.1, 4.2, 4.4];
  const gr = computeGutenbergRichter(smallMags);
  assert.equal(gr.valid, false, 'Expected GR invalid for N=10');
  assert.equal(gr.b, null);

  const smallEvents = smallMags.map((mag, i) => ({ ts: 1700000000 + i * 3600, mag }));
  const om = computeOmoriUtsu(smallEvents);
  assert.equal(om.valid, false, 'Expected Omori invalid for small sequence');
  assert.equal(om.p, null);
  return `GR valid=${gr.valid} (${gr.reason}), Omori valid=${om.valid}`;
});

// 3. Real replays-quake.json Palu 2018 & Lombok 2018
const replayPath = resolve(appRoot, 'public/data/replays-quake.json');
const replayData = JSON.parse(readFileSync(replayPath, 'utf8'));

for (const id of ['palu-2018', 'lombok-2018']) {
  runTest(`Replay ${id} GR & Omori`, () => {
    const scenario = replayData.scenarios.find((s) => s.id === id);
    assert.ok(scenario, `Scenario ${id} missing`);
    const events = scenario.events;
    const gr = computeGutenbergRichter(events.map((e) => e.mag));
    const om = computeOmoriUtsu(events);

    assert.equal(gr.valid, true, `GR invalid for ${id}: ${gr.reason}`);
    assert.ok(Number.isFinite(gr.b) && gr.b > 0.3 && gr.b < 2.5, `Unexpected b=${gr.b}`);

    assert.equal(om.valid, true, `Omori invalid for ${id}: ${om.reason}`);
    // Lombok 2018 is an M6.9-M6.9 doublet (Aug 5 & Aug 19); the fit stops at the second one
    const pMin = 0.6;
    assert.ok(om.p >= pMin && om.p <= 1.6, `Expected p in [${pMin}, 1.6] for ${id}, got ${om.p}`);
    assert.ok(om.c > 0, `Expected c > 0, got ${om.c}`);
    assert.ok(om.K > 0, `Expected K > 0, got ${om.K}`);
    assert.ok(om.bins.length >= 10 && om.bins.length <= 14, `Expected 10-14 bins, got ${om.bins.length}`);

    return `N=${events.length} | GR: Mc=${gr.mc.toFixed(1)}, b=${gr.b.toFixed(3)}±${gr.sigmaB.toFixed(3)}, a=${gr.a.toFixed(2)} | Omori: nAfter=${om.nAftershocks}, K=${om.K.toFixed(2)}, c=${om.c.toFixed(4)}, p=${om.p.toFixed(3)}, R2=${om.r2 !== null ? om.r2.toFixed(3) : 'n/a'}`;
  });
}

// 3b. Aftershock selection
runTest('Omori aftershock selection', () => {
  const t0 = 1700000000;
  const main = { ts: t0, mag: 7.0, lat: 0, lon: 120 };
  const near = Array.from({ length: 40 }, (_, i) => ({ ts: t0 + 3600 * 1.15 ** i, mag: 4.5, lat: 0.1, lon: 120 }));
  const far = Array.from({ length: 200 }, (_, i) => ({ ts: t0 + 3600 * (i + 1), mag: 4.5, lat: -8, lon: 107 }));
  const until = t0 + 30 * 86400;

  const base = computeOmoriUtsu([main, ...near], { until });
  const mixed = computeOmoriUtsu([main, ...near, ...far], { until });
  assert.equal(base.valid, true, base.reason);
  assert.equal(mixed.nAftershocks, base.nAftershocks, 'Distant events must not count as aftershocks');
  assert.equal(mixed.p, base.p);

  const onlyFar = computeOmoriUtsu([main, ...far], { until });
  assert.equal(onlyFar.valid, false, 'A catalog of distant events must not produce a fit');

  const doublet = { ts: t0 + 2 * 86400, mag: 7.0, lat: 0.1, lon: 120 };
  const cut = computeOmoriUtsu([main, ...near, doublet], { until });
  assert.ok(cut.nAftershocks < base.nAftershocks, 'An equally large event must end the sequence');

  const noCoords = computeOmoriUtsu([main, ...near].map(({ ts, mag }) => ({ ts, mag })));
  assert.equal(noCoords.nAftershocks, near.length, 'Without coordinates all later events count');
  return `near=${base.nAftershocks}, after doublet cut=${cut.nAftershocks}`;
});

// 4. GMICE monotonicity & 3 physical benchmarks
runTest('GMICE monotonicity & benchmarks', () => {
  const b1 = estimateLocalShake({ mag: 7.5, depthKm: 15, epiDistKm: 20, regime: 'crustal' });
  const b2 = estimateLocalShake({ mag: 6.5, depthKm: 30, epiDistKm: 120, regime: 'megathrust' });
  const b3 = estimateLocalShake({ mag: 5.0, depthKm: 15, epiDistKm: 350, regime: 'crustal' });

  assert.ok(b1.mmi >= 7.0 && b1.mmi <= 9.5, `B1 MMI expected [7.0, 9.5], got ${b1.mmi}`);
  assert.ok(b2.mmi >= 3.8 && b2.mmi <= 6.2, `B2 MMI expected [3.8, 6.2], got ${b2.mmi}`);
  assert.ok(b3.mmi >= 1.0 && b3.mmi <= 2.5, `B3 MMI expected [1.0, 2.5], got ${b3.mmi}`);

  // Monotonic decrease check with distance across all three regimes
  const dists = [5, 25, 60, 120, 250];
  for (const regime of ['crustal', 'megathrust', 'intraslab']) {
    let prevPga = Infinity;
    let prevMmi = Infinity;
    for (const epiDistKm of dists) {
      const r = estimateLocalShake({ mag: 6.8, depthKm: 20, epiDistKm, regime });
      assert.ok(r.pgaGal < prevPga, `${regime}: PGA not strictly decreasing at ${epiDistKm} km`);
      assert.ok(r.mmi <= prevMmi, `${regime}: MMI increased at ${epiDistKm} km`);
      prevPga = r.pgaGal;
      prevMmi = r.mmi;
    }
  }

  return `M7.5c@20=${b1.pgaGal.toFixed(1)}Gal/MMI ${b1.mmi.toFixed(2)}(${b1.mmiRoman}), M6.5m@120=${b2.pgaGal.toFixed(1)}Gal/MMI ${b2.mmi.toFixed(2)}(${b2.mmiRoman}), M5.0c@350=${b3.pgaGal.toFixed(2)}Gal/MMI ${b3.mmi.toFixed(2)}(${b3.mmiRoman})`;
});

// 5. Wave simulator & EMSC stream safe Node smoke tests
runTest('wave-sim reducedMotion & emsc-stream Node guard', () => {
  const sources = new Map();
  const layers = new Map();
  const mockMap = {
    getSource: (id) => sources.get(id),
    addSource: (id, spec) => {
      const src = {
        data: spec.data,
        setData(d) {
          this.data = d;
        },
      };
      sources.set(id, src);
    },
    getLayer: (id) => layers.get(id),
    addLayer: (spec) => layers.set(spec.id, spec),
    setPaintProperty: () => {},
  };

  let tickState = null;
  const sim = createWaveSimulator({
    map: mockMap,
    getPalette: () => ({ slab: '#5cc8ff', crustal: '#ff5c6c' }),
    reducedMotion: () => true,
    onTick: (s) => {
      tickState = s;
    },
  });

  const started = sim.start({ lon: 119.85, lat: -0.26, depth: 20 }, { lon: 119.87, lat: -0.9 });
  assert.equal(started, true);
  assert.equal(sim.isActive(), true);
  assert.equal(tickState.radiusPKm, 180);
  assert.equal(tickState.radiusSKm, 105);
  assert.ok(tickState.tP > 0 && tickState.tS > tickState.tP && tickState.spLead > 0);
  assert.equal(sources.get('wave-sim-p').data.features[0].geometry.coordinates.length, 73);
  sim.stop();
  assert.equal(sim.isActive(), false);

  const statuses = [];
  const stream = createEmscStream({
    bbox: [94, -12, 142, 7],
    onEvent: () => {},
    onStatus: (s) => statuses.push(s),
  });
  stream.start();
  stream.stop();
  return `wave-sim static P=180/S=105 km, spLead=${tickState.spLead.toFixed(2)}s; emsc-stream OK`;
});

// 6. Optional peer checks when export-catalog.js and mekDariNodal exist
const exportPath = resolve(appRoot, 'src/scripts/export-catalog.js');
if (existsSync(exportPath)) {
  const mod = await import(pathToFileURL(exportPath).href);
  runTest('export-catalog.js (optional peer)', () => {
    assert.equal(typeof mod.toSeismoCsv, 'function');
    assert.equal(typeof mod.toSeismoGeoJson, 'function');
    const sample = [{ id: 't1', ts: 1700000000, lat: -6.2, lon: 106.8, depth: 10, mag: 4.5, src: 'BMKG', place: 'Jawa' }];
    const csv = mod.toSeismoCsv(sample);
    const gj = mod.toSeismoGeoJson(sample);
    assert.ok(csv.includes('t1'));
    assert.equal(gj.type, 'FeatureCollection');
    assert.equal(gj.features.length, 1);
    return `CSV ${csv.length}B, GeoJSON features=${gj.features.length}`;
  });
}

const intiPath = resolve(appRoot, 'src/scripts/penampang/inti.js');
if (existsSync(intiPath)) {
  const mod = await import(pathToFileURL(intiPath).href);
  if (typeof mod.mekDariNodal === 'function') {
    runTest('penampang/inti.js mekDariNodal (optional peer)', () => {
      const m = mod.mekDariNodal(110, 25, 90);
      assert.ok(m.np1 && m.np2 && m.T && m.P);
      assert.equal(mod.klasifikasiMekanisme?.(90), 'Sesar Naik');
      assert.equal(mod.klasifikasiMekanisme?.(-90), 'Sesar Turun');
      assert.equal(mod.klasifikasiMekanisme?.(0), 'Sesar Geser');
      return `np1=(${m.np1.strike.toFixed(0)}/${m.np1.dip.toFixed(0)}/${m.np1.rake.toFixed(0)})`;
    });
  }
}

if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}
console.log('ALL SEISMO-CORE CHECKS PASSED');
