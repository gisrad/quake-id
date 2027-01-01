import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import quake from '../worker/index.js';
import { withIngestLease } from '../worker/sentinel-ingest.js';

const now = () => Math.floor(Date.now() / 1000);
const quakeSources = { USGS: 2, BMKG_live30: 2, BMKG_gempaQL: 2, BMKG_auto: 1, BMKG_dirasakan: 1, BMKG_terkini: 1 };
const deferred = () => Promise.withResolvers();

async function createDb(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(await readFile(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  let writes = 0;
  function prepare(query, params = []) {
    return {
      bind: (...args) => prepare(query, args),
      first: async () => sql.prepare(query).get(...params),
      all: async () => ({ results: sql.prepare(query).all(...params) }),
      run: async () => {
        writes += 1;
        return { meta: { changes: sql.prepare(query).run(...params).changes } };
      }
    };
  }
  return {
    sql,
    DB: { prepare, batch: (list) => Promise.all(list.map((stmt) => stmt.run())) },
    writes: () => writes,
    meta(key, value) {
      sql.prepare('INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)').run(key, JSON.stringify(value));
    }
  };
}

function installCache(t) {
  const store = new Map();
  const original = globalThis.caches;
  globalThis.caches = {
    default: {
      match: async (req) => store.get(req.url)?.clone(),
      put: async (req, res) => { store.set(req.url, res.clone()); },
      delete: async (req) => store.delete(req.url)
    }
  };
  t.after(() => { globalThis.caches = original; });
}

async function scheduled(env) {
  const jobs = [];
  await quake.scheduled({}, env, { waitUntil(job) { jobs.push(job); } });
  await Promise.all(jobs);
}

test('public GET/HEAD never writes D1 or hits upstream on cold or stale catalogues', async (t) => {
  installCache(t);
  const original = globalThis.fetch;
  let upstream = 0;
  globalThis.fetch = async () => { upstream += 1; throw new Error('Unexpected upstream'); };
  t.after(() => { globalThis.fetch = original; });

  const db = await createDb(t);
  const cold = await quake.fetch(new Request('https://quake.test/api/quakes?refresh=1'), { DB: db.DB }, { waitUntil() {} });
  assert.equal(cold.status, 200);
  assert.equal(cold.headers.get('cache-control'), 'no-store');
  assert.equal((await cold.json()).health.state, 'unavailable');

  db.meta('last_ingest', { at: now() - 3700, sources: quakeSources });
  const stale = await quake.fetch(new Request('https://quake.test/api/quakes?refresh=1'), { DB: db.DB }, { waitUntil() {} });
  assert.equal(stale.status, 200);
  assert.equal((await stale.json()).health.state, 'stale');

  const statusHead = await quake.fetch(new Request('https://quake.test/api/status', { method: 'HEAD' }), { DB: db.DB }, { waitUntil() {} });
  assert.equal(statusHead.status, 200);

  const postRes = await quake.fetch(new Request('https://quake.test/api/quakes', { method: 'POST' }), { DB: db.DB }, { waitUntil() {} });
  assert.equal(postRes.status, 405);

  assert.equal(db.writes(), 0);
  assert.equal(upstream, 0);
});

test('withIngestLease excludes overlap and protects successor owners', async (t) => {
  const db = await createDb(t);
  const first = deferred();
  const firstRan = deferred();
  const older = withIngestLease(db.DB, async () => { firstRan.resolve(); await first.promise; });
  await firstRan.promise;

  let overlaps = 0;
  await withIngestLease(db.DB, () => { overlaps += 1; });
  assert.equal(overlaps, 0);

  db.sql.prepare('UPDATE meta SET value=? WHERE key=?').run(`${now() - 1}:expired`, 'scheduled_ingest_lease');
  const later = deferred();
  const laterRan = deferred();
  const newer = withIngestLease(db.DB, async () => { laterRan.resolve(); await later.promise; });
  await laterRan.promise;

  const owner = db.sql.prepare('SELECT value FROM meta WHERE key=?').get('scheduled_ingest_lease').value;
  first.resolve();
  await older;
  assert.equal(db.sql.prepare('SELECT value FROM meta WHERE key=?').get('scheduled_ingest_lease').value, owner);

  later.resolve();
  await newer;
  assert.equal(db.sql.prepare('SELECT value FROM meta WHERE key=?').get('scheduled_ingest_lease'), undefined);
});

test('cron fuses BMKG+USGS, enriches USGS moment-tensor & PAGER, and never publishes tsunami', async (t) => {
  installCache(t);
  const db = await createDb(t);
  const original = globalThis.fetch;
  const at = now() - 600;

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('eventid=merged')) {
      return Response.json({
        id: 'merged',
        properties: {
          alert: 'yellow',
          tsunami: 1,
          products: {
            'moment-tensor': [{
              properties: {
                'nodal-plane-1-strike': '86.5',
                'nodal-plane-1-dip': '74.1',
                'nodal-plane-1-rake': '-156.5',
                'nodal-plane-2-strike': '349.7',
                'nodal-plane-2-dip': '67.4',
                'nodal-plane-2-rake': '-17.3',
                'tensor-mrr': '1.2e17',
                'tensor-mtt': '-0.9e17',
                'tensor-mpp': '-0.3e17',
                'tensor-mrt': '0.2e17',
                'tensor-mrp': '-0.4e17',
                'tensor-mtp': '0.8e17'
              }
            }]
          }
        }
      });
    }
    if (u.includes('seismicportal.eu')) {
      return Response.json({ features: [{ properties: { unid: 'emsc1', time: new Date(at * 1000).toISOString(), lat: -7.4, lon: 110.1, felt: 42 } }] });
    }
    if (u.includes('live30event')) return new Response('<Infogempa/>');
    if (u.includes('autogempa')) {
      return Response.json({
        Infogempa: {
          gempa: {
            DateTime: new Date(at * 1000).toISOString(),
            Coordinates: '-7.4,110.1',
            Magnitude: '5.6',
            Kedalaman: '31 km',
            Wilayah: 'Jawa Tengah',
            Dirasakan: 'III Yogyakarta',
            Potensi: 'Tidak berpotensi tsunami'
          }
        }
      });
    }
    if (u.includes('data.bmkg')) return Response.json({ Infogempa: { gempa: [] } });
    if (u.includes('gempaQL')) return Response.json({ features: [] });
    return Response.json({
      features: [
        { id: 'merged', properties: { mag: 5.6, time: at * 1000, tsunami: 1 }, geometry: { coordinates: [110.1, -7.4, 31] } }
      ]
    });
  };
  t.after(() => { globalThis.fetch = original; });

  await scheduled({ DB: db.DB });
  const body = await (await quake.fetch(new Request('https://quake.test/api/quakes?hours=24'), { DB: db.DB }, { waitUntil() {} })).json();
  assert.equal(body.health.state, 'ready');
  const ev = body.events.find((e) => e.id === 'merged');
  assert.equal(ev.src, 'BMKG+USGS');
  assert.equal(ev.pager, 'yellow');
  assert.equal(ev.mt?.np1?.strike, 86.5);
  assert.equal(ev.mt?.src, 'USGS');
  assert.ok(body.events.every((e) => !Object.hasOwn(e, 'tsunami')));
});

test('Workers AI precomputes explainers, 7d digest, and enforces $3.50/mo circuit breaker with zero D1 writes on GET', async (t) => {
  installCache(t);
  const db = await createDb(t);
  const original = globalThis.fetch;
  const at = now() - 300;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('live30event')) return new Response('<Infogempa/>');
    if (u.includes('autogempa')) {
      return Response.json({
        Infogempa: {
          gempa: {
            DateTime: new Date(at * 1000).toISOString(),
            Coordinates: '-7.4,110.1',
            Magnitude: '5.4',
            Kedalaman: '18 km',
            Wilayah: 'Jawa Tengah',
            Dirasakan: 'III Yogyakarta',
            Potensi: 'Tidak berpotensi tsunami'
          }
        }
      });
    }
    if (u.includes('data.bmkg')) return Response.json({ Infogempa: { gempa: [] } });
    if (u.includes('gempaQL')) return Response.json({ features: [] });
    if (u.includes('eventid=') || u.includes('seismicportal.eu')) return new Response('{}', { status: 404 });
    return Response.json({
      features: [{ id: 'sig1', properties: { mag: 5.4, time: at * 1000 }, geometry: { coordinates: [110.1, -7.4, 18] } }]
    });
  };
  t.after(() => { globalThis.fetch = original; });

  let aiCalls = 0;
  const mockAi = {
    async run() {
      aiCalls += 1;
      return { response: 'Aktivitas gempa tercatat pada kedalaman dangkal di Jawa Tengah. Informasi dan peringatan resmi tetap mengacu pada BMKG InaTEWS.' };
    }
  };

  await scheduled({ DB: db.DB, AI: mockAi });
  assert.equal(aiCalls, 3); // 24h brief + 7d digest + 1 precomputed explainer

  const writesBefore = db.writes();
  const explainBody = await (await quake.fetch(new Request('https://quake.test/api/explain?id=sig1'), { DB: db.DB, AI: mockAi }, { waitUntil() {} })).json();
  assert.equal(explainBody.engine, 'workers-ai');
  assert.equal(explainBody.precomputed, true);
  assert.equal(aiCalls, 3); // served from precomputed metadata!

  const briefBody = await (await quake.fetch(new Request('https://quake.test/api/brief'), { DB: db.DB, AI: mockAi }, { waitUntil() {} })).json();
  assert.equal(briefBody.digest_7d?.engine, 'workers-ai');
  assert.equal(db.writes(), writesBefore);

  // Trigger hard budget cap ($3.50/mo) and confirm circuit breaker
  const month = new Date().toISOString().slice(0, 7);
  db.meta('ai_budget_v1', { month, calls: 999, brief_calls: 0, digest_calls: 0, precompute_calls: 0, est_neurons: 600000, est_usd: 3.85, cap_usd: 3.5, updated_at: now() });
  db.sql.prepare('INSERT INTO quakes (id,origin_ts,lat,lon,depth_km,mag,source,place) VALUES (?,?,?,?,?,?,?,?)')
    .run('sig2', at - 10, -7.2, 110.2, 20, 5.2, 'USGS', 'Jawa Tengah');

  const guardedExplain = await (await quake.fetch(new Request('https://quake.test/api/explain?id=sig2'), { DB: db.DB, AI: mockAi }, { waitUntil() {} })).json();
  assert.equal(guardedExplain.engine, 'deterministic');
  assert.equal(guardedExplain.budget_guarded, true);
  assert.equal(aiCalls, 3); // zero AI calls when capped!

  const statusBody = await (await quake.fetch(new Request('https://quake.test/api/status'), { DB: db.DB, AI: mockAi }, { waitUntil() {} })).json();
  assert.equal(statusBody.ai_budget?.cap_usd, 3.5);
  assert.equal(statusBody.ai_budget?.guarded, true);
});

test('security headers, CSP wss://, scanner probe 404, and atomic Cache-Control', async (t) => {
  const db = await createDb(t);
  const assets = {
    async fetch(req) {
      const p = new URL(req.url).pathname;
      const ct = p.endsWith('.woff2') ? 'font/woff2' : p.endsWith('.geojson') ? 'application/geo+json' : 'text/html; charset=utf-8';
      return new Response('ok', { status: 200, headers: { 'content-type': ct } });
    }
  };

  const probe = await quake.fetch(new Request('https://quake.test/.env'), { DB: db.DB, ASSETS: assets }, { waitUntil() {} });
  assert.equal(probe.status, 404);
  assert.equal(probe.headers.get('cache-control'), 'no-store');

  const wp = await quake.fetch(new Request('https://quake.test/wp-login.php'), { DB: db.DB, ASSETS: assets }, { waitUntil() {} });
  assert.equal(wp.status, 404);

  const html = await quake.fetch(new Request('https://quake.test/'), { DB: db.DB, ASSETS: assets }, { waitUntil() {} });
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('x-frame-options'), 'DENY');
  assert.equal(html.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(html.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(html.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.match(html.headers.get('content-security-policy') || '', /wss:\/\/www\.seismicportal\.eu/);
  assert.match(html.headers.get('content-security-policy') || '', /font-src 'self'/);

  const font = await quake.fetch(new Request('https://quake.test/fonts/Newsreader-wght.woff2'), { DB: db.DB, ASSETS: assets }, { waitUntil() {} });
  assert.equal(font.headers.get('cache-control'), 'public, max-age=31536000, immutable');

  const geo = await quake.fetch(new Request('https://quake.test/data/gem-faults-id.geojson'), { DB: db.DB, ASSETS: assets }, { waitUntil() {} });
  assert.equal(geo.headers.get('cache-control'), 'public, max-age=86400');
});
