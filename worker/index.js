// Worker publik quake.transbulent.id: aset statis, fusi real-time BMKG SeisComP (live30event + gempaQL) + BMKG MMI + USGS ComCat ke D1.
import { describeIngest, publicRun, recordIngestFailure, sourceFailure, withIngestLease } from './sentinel-ingest.js';


const USGS_BASE = 'https://earthquake.usgs.gov/fdsnws/event/1/query';
const BMKG_BASE = 'https://data.bmkg.go.id/DataMKG/TEWS';
const INATEWS_GCS = 'https://bmkg-content-inatews.storage.googleapis.com';
const BBOX = { minLon: 94.0, maxLon: 141.2, minLat: -11.8, maxLat: 7.0 };

const RETAIN_SECONDS = 30 * 24 * 3600;
const STALE_SECONDS = 10 * 60;
const SOURCES = ['USGS', 'BMKG_live30', 'BMKG_gempaQL', 'BMKG_auto', 'BMKG_dirasakan', 'BMKG_terkini'];
const VALID_HOURS = [24, 72, 168, 720];
const CACHE_VER = 5;
const ROWS_PER_INSERT = 5; // 15 kolom x 5 baris = 75 parameter (< batas 100 parameter D1)
const AI_MODELS = ['@cf/aisingapore/gemma-sea-lion-v4-27b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
const AI_MONTHLY_CAP_USD = 3.50;
const AI_FREE_NEURONS_PER_DAY = 10000;
const AI_FREE_NEURONS_MONTHLY_BUFFER = 250000;
const AI_USD_PER_1K_NEURONS = 0.011;
const AI_MODEL_RATES = {
  '@cf/aisingapore/gemma-sea-lion-v4-27b-it': { inPer1M: 31876, outPer1M: 50488 },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { inPer1M: 26636, outPer1M: 204818 }
};
const AI_BRIEF_MIN_INTERVAL_SEC = 30 * 60;
const AI_BRIEF_MAX_AGE_SEC = 6 * 3600;
const AI_DIGEST_MIN_INTERVAL_SEC = 6 * 3600;
const AI_EXPLAIN_TTL_SEC = 24 * 3600;
const AI_EXPLAINS_MAX_ENTRIES = 60;
const AI_EXPLAINS_RETAIN_SEC = 30 * 24 * 3600;
const LIVE_ENRICH_WINDOW_SEC = 14 * 24 * 3600;
const LIVE_ENRICH_RECHECK_SEC = 30 * 60;
const LIVE_ENRICH_MAX_ATTEMPTS = 3;
const LIVE_ENRICH_MAX_PER_RUN = 3;
const PAGER_LEVELS = new Set(['green', 'yellow', 'orange', 'red']);
const EVENT_ID_RX = /^[A-Za-z0-9._:-]{2,64}$/;
const AI_RATE_WINDOW_SEC = 10 * 60;
const AI_RATE_GLOBAL_MAX = 20;
const AI_RATE_ACTOR_MAX = 5;
const aiExplainRates = new Map();

const BRIEF_SYSTEM_PROMPT =
  'Kamu adalah asisten komunikasi risiko gempa Indonesia yang tenang, akurat, dan netral. ' +
  'Ringkas aktivitas gempa 24 jam dalam 2–3 kalimat bahasa Indonesia biasa (tanpa markdown, tanpa bullet) hanya berdasarkan fakta yang diberikan. ' +
  'Jangan memprediksi gempa susulan atau gempa besar, jangan mengklaim penyebab sesar/megathrust secara pasti, dan ingatkan bahwa peringatan resmi tetap mengacu pada BMKG InaTEWS.';

const DIGEST_7D_SYSTEM_PROMPT =
  'Kamu adalah asisten komunikasi risiko gempa Indonesia yang tenang, akurat, dan netral. ' +
  'Susun ringkasan tektonik 7 hari dalam 2–3 kalimat bahasa Indonesia biasa (tanpa markdown, tanpa bullet) hanya berdasarkan statistik yang diberikan. ' +
  'Jangan memprediksi gempa susulan atau gempa besar, jangan mengklaim penyebab sesar/megathrust secara pasti, dan ingatkan bahwa peringatan resmi tetap mengacu pada BMKG InaTEWS.';

const EXPLAIN_SYSTEM_PROMPT =
  'Kamu adalah asisten informasi seismologi Indonesia yang tenang dan faktual. ' +
  'Jelaskan data satu kejadian gempa dalam 2–3 kalimat bahasa Indonesia biasa (tanpa markdown, tanpa bullet) hanya berdasarkan angka dan keterangan yang diberikan: ' +
  'artinya magnitudo dan kategori kedalaman terhadap potensi guncangan di permukaan, mekanisme fokus jika tersedia, laporan dirasakan jika ada, serta catatan bahwa informasi/peringatan resmi tetap mengacu pada BMKG InaTEWS.';

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tiles.openfreemap.org https://s3.amazonaws.com https://server.arcgisonline.com https://*.basemaps.cartocdn.com https://tile.openstreetmap.org",
  "connect-src 'self' https://tiles.openfreemap.org https://s3.amazonaws.com https://server.arcgisonline.com https://*.basemaps.cartocdn.com https://tile.openstreetmap.org https://cloudflareinsights.com wss://www.seismicportal.eu",
  "font-src 'self'",
  "worker-src 'self' blob:",
  "child-src blob:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');

const SCANNER_DOTENV_RE = /(?:^|\/)\.env(?:$|[._-])|\.env(?:\.[a-z0-9_-]+)?$/i;
const SCANNER_EXT_RE =
  /\.(?:php[0-9]?|phtml|phar|asp|aspx|jsp|jspx|cgi|pl|py|sh|sql|sqlite3?|dump|zip|rar|7z|tar|gz|tgz|bz2|xz|bak|old|orig|save|swp|swo|log|ya?ml|ini|conf|config)$/i;
const SCANNER_PREFIX_RE =
  /^\/(?:wp-(?:admin|content|includes|json|login|config|cron|signup|trackback)(?:\/|$|\.)|wordpress(?:\/|$)|xmlrpc\.php$|phpmyadmin(?:\/|$)|pma(?:\/|$)|adminer(?:\/|$|\.)|cgi-bin(?:\/|$)|vendor\/|___proxy_subdomain|livewire\/|telescope(?:\/|$)|_profiler(?:\/|$)|actuator(?:\/|$)|server-status$|admin\/login(?:\/|$)|\.(?:git|svn|hg|aws|ssh|docker|vscode|DS_Store)(?:\/|$))/i;

export function isScannerProbePath(pathname) {
  if (typeof pathname !== 'string' || pathname.length === 0) return false;
  if (pathname.includes('\0') || pathname.includes('\\')) return true;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return true;
  return (
    SCANNER_DOTENV_RE.test(decoded) ||
    SCANNER_EXT_RE.test(decoded) ||
    SCANNER_PREFIX_RE.test(decoded)
  );
}

const TILE_ROUTE_RX = /^\/api\/tiles\/(dark|dark_ref|light|light_ref|esri)\/(\d{1,2})\/(\d+)\/(\d+)\.(png|jpg)$/;
const TILE_HEADERS = {
  'User-Agent': 'Sentinel-Transbulent/1.0 (+https://quake.transbulent.id)',
  Accept: 'image/png,image/jpeg,image/*,*/*'
};

const MMI_MAP = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
const FETCH_HEADERS = {
  'User-Agent': 'SentinelSeismik-Transbulent/1.0 (+https://quake.transbulent.id)',
  Accept: 'application/json, application/xml, text/xml, */*'
};

function securityHeaders(headers) {
  headers.set('Content-Security-Policy', CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  return headers;
}

function json(body, status = 200, cacheSeconds = 0) {
  const headers = securityHeaders(new Headers({ 'content-type': 'application/json; charset=utf-8' }));
  headers.set('Cache-Control', cacheSeconds ? `public, max-age=${cacheSeconds}` : 'no-store');
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(JSON.stringify(body), { status, headers });
}

function snapHours(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 24;
  for (const bucket of VALID_HOURS) {
    if (n <= bucket) return bucket;
  }
  return VALID_HOURS[VALID_HOURS.length - 1];
}

function quakeCacheRequest(hours) {
  return new Request(`https://cache.quake.transbulent.internal/api/quakes?v=${CACHE_VER}&hours=${hours}`, { method: 'GET' });
}

function briefCacheRequest() {
  return new Request(`https://cache.quake.transbulent.internal/api/brief?v=${CACHE_VER}`, { method: 'GET' });
}

function explainCacheRequest(id) {
  return new Request(`https://cache.quake.transbulent.internal/api/explain?v=${CACHE_VER}&id=${encodeURIComponent(id)}`, { method: 'GET' });
}

function inBbox(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lon >= BBOX.minLon &&
    lon <= BBOX.maxLon &&
    lat >= BBOX.minLat &&
    lat <= BBOX.maxLat
  );
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function parseMaxMmi(dirasakan) {
  if (!dirasakan || typeof dirasakan !== 'string') return null;
  let best = 0;
  const rx = /(?:^|[\s,;/-])(X|IX|VIII|VII|VI|V|IV|III|II|I)(?=\s|[-,;]|$)/g;
  for (const m of dirasakan.matchAll(rx)) {
    const val = MMI_MAP[m[1]] || 0;
    if (val > best) best = val;
  }
  return best > 0 ? best : null;
}

function parseUtcStamp(raw, isSlash = false) {
  if (!raw || typeof raw !== 'string') return null;
  let s = raw.trim();
  if (isSlash) s = s.replace(/\//g, '-');
  s = s.replace(/\s+/g, 'T');
  const dot = s.indexOf('.');
  if (dot !== -1) s = s.slice(0, dot + 4);
  if (!s.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(s)) s += 'Z';
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function xmlTag(block, name) {
  const m = block.match(new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i'));
  return m ? m[1].trim() : null;
}

function parseLive30Xml(xmlText) {
  if (!xmlText || typeof xmlText !== 'string') return [];
  const out = [];
  const blocks = xmlText.match(/<gempa>[\s\S]*?<\/gempa>/gi) || [];
  for (const block of blocks) {
    const id = xmlTag(block, 'eventid');
    const ts = parseUtcStamp(xmlTag(block, 'waktu'), true);
    const lat = parseFloat(xmlTag(block, 'lintang'));
    const lon = parseFloat(xmlTag(block, 'bujur'));
    const depth = parseFloat(xmlTag(block, 'dalam'));
    const mag = parseFloat(xmlTag(block, 'mag'));
    const area = xmlTag(block, 'area');
    if (!id || ts === null || !inBbox(lat, lon) || !Number.isFinite(mag) || mag < 2.0) continue;
    out.push({
      id,
      origin_ts: ts,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      depth_km: Number(Math.max(1, Number.isFinite(depth) ? depth : 10).toFixed(1)),
      mag: Number(mag.toFixed(1)),
      mag_type: null,
      source: 'BMKG-RT',
      place: area || null,
      bmkg_wilayah: null,
      bmkg_dirasakan: null,
      max_mmi: null,
      potensi: null,
      shakemap: null,
      url: null
    });
  }
  return out;
}

function parseGempaQl(geo) {
  if (!geo || !Array.isArray(geo.features)) return [];
  const out = [];
  for (const f of geo.features) {
    const p = f.properties || {};
    const coords = f.geometry?.coordinates || [];
    const lon = parseFloat(coords[0]);
    const lat = parseFloat(coords[1]);
    // Perhatian: coords[2] pada gempaQL selalu placeholder "1"; baca kedalaman sebenarnya dari p.depth
    const depth = parseFloat(p.depth);
    const mag = parseFloat(p.mag);
    const ts = parseUtcStamp(p.time, false);
    const id = p.id ? String(p.id).trim() : null;
    if (!id || ts === null || !inBbox(lat, lon) || !Number.isFinite(mag) || mag < 2.0) continue;
    out.push({
      id,
      origin_ts: ts,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      depth_km: Number(Math.max(1, Number.isFinite(depth) ? depth : 10).toFixed(1)),
      mag: Number(mag.toFixed(1)),
      mag_type: p.magType || null,
      source: 'BMKG-RT',
      place: p.place ? String(p.place).trim() : null,
      bmkg_wilayah: null,
      bmkg_dirasakan: null,
      max_mmi: null,
      potensi: null,
      shakemap: null,
      url: null
    });
  }
  return out;
}

function parseBmkgCoords(item) {
  if (item.Coordinates && typeof item.Coordinates === 'string') {
    const parts = item.Coordinates.split(',').map((s) => Number(s.trim()));
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return { lat: parts[0], lon: parts[1] };
    }
  }
  const latStr = String(item.Lintang || '');
  const lonStr = String(item.Bujur || '');
  const latVal = parseFloat(latStr);
  const lonVal = parseFloat(lonStr);
  if (!Number.isFinite(latVal) || !Number.isFinite(lonVal)) return null;
  const lat = /LS/i.test(latStr) ? -Math.abs(latVal) : Math.abs(latVal);
  const lon = /BB/i.test(lonStr) ? -Math.abs(lonVal) : Math.abs(lonVal);
  return { lat, lon };
}

function parseBmkgAdvisory(item) {
  if (!item || !item.DateTime) return null;
  const ms = Date.parse(item.DateTime);
  if (!Number.isFinite(ms)) return null;
  const coords = parseBmkgCoords(item);
  if (!coords || !inBbox(coords.lat, coords.lon)) return null;
  const mag = parseFloat(item.Magnitude);
  const depth = parseFloat(String(item.Kedalaman || '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(mag)) return null;
  const dirasakan = item.Dirasakan && item.Dirasakan !== '-' ? String(item.Dirasakan).trim() : null;
  const potensi = item.Potensi && item.Potensi !== '-' ? String(item.Potensi).trim() : null;
  const ts = Math.floor(ms / 1000);
  return {
    origin_ts: ts,
    lat: Number(coords.lat.toFixed(4)),
    lon: Number(coords.lon.toFixed(4)),
    depth_km: Number(Math.max(1, Number.isFinite(depth) ? depth : 10).toFixed(1)),
    mag: Number(mag.toFixed(1)),
    bmkg_wilayah: item.Wilayah ? String(item.Wilayah).trim() : null,
    bmkg_dirasakan: dirasakan,
    max_mmi: parseMaxMmi(dirasakan),
    potensi,
    shakemap: item.Shakemap ? String(item.Shakemap).trim() : null
  };
}

async function fetchJson(url, timeoutMs = 18000) {
  const res = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(18000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function readMetaJson(env, key) {
  const row = await env.DB.prepare('SELECT value FROM meta WHERE key=?').bind(key).first();
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

async function upsertMeta(db, key, value) {
  await db
    .prepare('INSERT INTO meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .bind(key, JSON.stringify(value))
    .run();
}

function monthKey(nowSec) {
  return new Date(nowSec * 1000).toISOString().slice(0, 7);
}

function estimateTokens(value) {
  const chars = typeof value === 'number' ? value : String(value || '').length;
  return Math.ceil(chars / 3.2);
}

function estimateNeurons(model, inTokens, outTokens) {
  const rate = AI_MODEL_RATES[model] || AI_MODEL_RATES[AI_MODELS[1]];
  return (inTokens / 1e6) * rate.inPer1M + (outTokens / 1e6) * rate.outPer1M;
}

function computeEstUsd(estNeurons) {
  const paidNeurons = Math.max(0, (Number(estNeurons) || 0) - AI_FREE_NEURONS_MONTHLY_BUFFER);
  return Number(((paidNeurons / 1000) * AI_USD_PER_1K_NEURONS).toFixed(6));
}

function normalizeBudget(raw, nowSec) {
  const month = monthKey(nowSec);
  if (!raw || typeof raw !== 'object' || raw.month !== month) {
    return {
      month,
      calls: 0,
      brief_calls: 0,
      digest_calls: 0,
      precompute_calls: 0,
      est_neurons: 0,
      est_usd: 0,
      cap_usd: AI_MONTHLY_CAP_USD,
      updated_at: nowSec
    };
  }
  const estNeurons = Number.isFinite(raw.est_neurons) ? raw.est_neurons : 0;
  const estUsd = Number.isFinite(raw.est_usd) ? raw.est_usd : computeEstUsd(estNeurons);
  return {
    month,
    calls: Number(raw.calls) || 0,
    brief_calls: Number(raw.brief_calls) || 0,
    digest_calls: Number(raw.digest_calls) || 0,
    precompute_calls: Number(raw.precompute_calls) || 0,
    est_neurons: Number(estNeurons.toFixed(2)),
    est_usd: Number(estUsd.toFixed(6)),
    cap_usd: AI_MONTHLY_CAP_USD,
    updated_at: Number(raw.updated_at) || nowSec
  };
}

function addBudgetUsage(budget, kind, aiResult, nowSec) {
  const estNeurons = Number((budget.est_neurons + (aiResult.neurons || 0)).toFixed(2));
  const next = {
    ...budget,
    calls: budget.calls + 1,
    brief_calls: budget.brief_calls + (kind === 'brief' ? 1 : 0),
    digest_calls: budget.digest_calls + (kind === 'digest' ? 1 : 0),
    precompute_calls: budget.precompute_calls + (kind === 'precompute' ? 1 : 0),
    est_neurons: estNeurons,
    est_usd: computeEstUsd(estNeurons),
    cap_usd: AI_MONTHLY_CAP_USD,
    updated_at: nowSec
  };
  return next;
}

function finiteNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function roundNumber(raw, digits = 1) {
  const n = finiteNumber(raw);
  return n === null ? null : Number(n.toFixed(digits));
}

function parseNodalPlane(props, prefix) {
  const strike = roundNumber(props?.[`${prefix}-strike`], 1);
  const dip = roundNumber(props?.[`${prefix}-dip`], 1);
  const rake = roundNumber(props?.[`${prefix}-rake`], 1);
  if (strike === null || dip === null || rake === null) return null;
  return { strike, dip, rake };
}

function parseUsgsMomentTensor(products) {
  if (!products || typeof products !== 'object') return null;
  const mtProps = products['moment-tensor']?.[0]?.properties || null;
  const fmProps = products['focal-mechanism']?.[0]?.properties || null;
  const primary = mtProps || fmProps;
  if (!primary || typeof primary !== 'object') return null;

  const np1 = parseNodalPlane(mtProps, 'nodal-plane-1') || parseNodalPlane(fmProps, 'nodal-plane-1');
  const np2 = parseNodalPlane(mtProps, 'nodal-plane-2') || parseNodalPlane(fmProps, 'nodal-plane-2');
  const tensorKeys = ['mrr', 'mtt', 'mpp', 'mrt', 'mrp', 'mtp'];
  const tensor = {};
  let hasTensor = false;
  for (const k of tensorKeys) {
    const val = finiteNumber(mtProps?.[`tensor-${k}`] ?? fmProps?.[`tensor-${k}`]);
    if (val !== null) {
      tensor[k] = val;
      hasTensor = true;
    }
  }
  if (!np1 && !np2 && !hasTensor) return null;
  const mt = { src: 'USGS' };
  if (np1) mt.np1 = np1;
  if (np2) mt.np2 = np2;
  if (hasTensor) Object.assign(mt, tensor);
  return mt;
}

function formatFocalSummary(mt) {
  if (!mt || typeof mt !== 'object') return null;
  const parts = [];
  if (mt.np1) parts.push(`NP1 strike ${mt.np1.strike}°, dip ${mt.np1.dip}°, rake ${mt.np1.rake}°`);
  if (mt.np2) parts.push(`NP2 strike ${mt.np2.strike}°, dip ${mt.np2.dip}°, rake ${mt.np2.rake}°`);
  if (!parts.length) return null;
  return `${parts.join('; ')} (${mt.src || 'USGS'})`;
}

async function enrichRecentEvents(env, nowSec) {
  const raw = await readMetaJson(env, 'live_enrich_v1');
  const map = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  let dirty = false;

  for (const [id, entry] of Object.entries(map)) {
    const refTs = Number(entry?.ts || entry?.checked_at || 0);
    if (!refTs || nowSec - refTs > RETAIN_SECONDS) {
      delete map[id];
      dirty = true;
    }
  }

  const res = await env.DB.prepare(
    'SELECT id, origin_ts, lat, lon, mag, bmkg_dirasakan FROM quakes WHERE origin_ts >= ? AND (mag >= 5.0 OR (bmkg_dirasakan IS NOT NULL AND mag >= 4.5)) ORDER BY origin_ts DESC LIMIT 30'
  )
    .bind(nowSec - LIVE_ENRICH_WINDOW_SEC)
    .all();

  const candidates = (res.results || [])
    .filter((r) => inBbox(r.lat, r.lon))
    .filter((r) => {
      const prev = map[r.id];
      if (prev?.mt) return false;
      if ((prev?.attempts || 0) >= LIVE_ENRICH_MAX_ATTEMPTS) return false;
      if (prev?.checked_at && nowSec - prev.checked_at <= LIVE_ENRICH_RECHECK_SEC) return false;
      return true;
    })
    .slice(0, LIVE_ENRICH_MAX_PER_RUN);

  for (const c of candidates) {
    const prev = map[c.id] || { ts: c.origin_ts, mt: null, pager: null, emscFelt: null, attempts: 0, checked_at: 0 };
    const next = {
      ...prev,
      ts: c.origin_ts,
      attempts: (Number(prev.attempts) || 0) + 1,
      checked_at: nowSec
    };

    if (!c.id.startsWith('bmg') && !c.id.startsWith('bmkg:')) {
      try {
        const detailUrl = `${USGS_BASE}?eventid=${encodeURIComponent(c.id)}&format=geojson`;
        const detail = await fetchJson(detailUrl, 8000);
        const props = detail?.properties;
        if (props && typeof props === 'object') {
          if (PAGER_LEVELS.has(props.alert)) next.pager = props.alert;
          const parsedMt = parseUsgsMomentTensor(props.products);
          if (parsedMt) next.mt = parsedMt;
        }
      } catch {
        // Kegagalan pengayaan USGS tidak menggagalkan cron utama
      }
    }

    if (!next.mt || !next.emscFelt) {
      try {
        const start = new Date((c.origin_ts - 90) * 1000).toISOString().slice(0, 19);
        const end = new Date((c.origin_ts + 90) * 1000).toISOString().slice(0, 19);
        const minlat = Math.max(BBOX.minLat, c.lat - 1.0).toFixed(2);
        const maxlat = Math.min(BBOX.maxLat, c.lat + 1.0).toFixed(2);
        const minlon = Math.max(BBOX.minLon, c.lon - 1.0).toFixed(2);
        const maxlon = Math.min(BBOX.maxLon, c.lon + 1.0).toFixed(2);
        const emscUrl =
          `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&start=${start}&end=${end}` +
          `&minlat=${minlat}&maxlat=${maxlat}&minlon=${minlon}&maxlon=${maxlon}&limit=3`;
        const emsc = await fetchJson(emscUrl, 6000);
        const features = Array.isArray(emsc?.features) ? emsc.features : [];
        for (const f of features) {
          const fp = f?.properties;
          const [elon, elat] = f?.geometry?.coordinates || [];
          const ets = parseUtcStamp(fp?.time, false);
          if (!fp || ets === null || !Number.isFinite(elat) || !Number.isFinite(elon)) continue;
          if (Math.abs(ets - c.origin_ts) > 90 || haversineKm(c.lat, c.lon, elat, elon) > 95) continue;
          const feltCount = finiteNumber(fp.felt);
          if (feltCount !== null && feltCount > 0) {
            next.emscFelt = Math.round(feltCount);
            break;
          }
        }
      } catch {
        // Kegagalan EMSC dibungkam agar tidak mengganggu status kesehatan cron
      }
    }

    map[c.id] = next;
    dirty = true;
  }

  if (dirty) {
    await upsertMeta(env.DB, 'live_enrich_v1', map);
  }
  return map;
}

async function purgeCache() {
  const cache = caches.default;
  await Promise.allSettled([
    ...VALID_HOURS.map((h) => cache.delete(quakeCacheRequest(h))),
    cache.delete(briefCacheRequest())
  ]);
}

function depthBandLabel(depthKm) {
  const d = Number(depthKm);
  if (!Number.isFinite(d) || d <= 60) return 'dangkal (<=60 km)';
  if (d <= 300) return 'menengah (60-300 km)';
  return 'dalam (>300 km)';
}

function extractAiText(res) {
  if (typeof res === 'string') return res;
  if (typeof res?.response === 'string') return res.response;
  const content = res?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

function sanitizeAiText(raw) {
  if (typeof raw !== 'string') return null;
  let text = raw
    .replace(/[*_`>#]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 35 || text.length > 750) return null;
  if (/\b(segera evakuasi|peringatan dini aktif|awas tsunami sekarang)\b/i.test(text)) return null;
  return text;
}

async function runWorkersAi(env, systemPrompt, userPrompt, maxTokens = 240) {
  if (!env?.AI || typeof env.AI.run !== 'function') return null;
  const inTokens = estimateTokens(systemPrompt) + estimateTokens(userPrompt);
  for (const model of AI_MODELS) {
    try {
      const res = await env.AI.run(model, {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: maxTokens,
        temperature: 0.2
      });
      const text = sanitizeAiText(extractAiText(res));
      if (text) {
        const outTokens = estimateTokens(text);
        const neurons = estimateNeurons(model, inTokens, outTokens);
        return { text, model, inTokens, outTokens, neurons };
      }
    } catch {
      // Coba model cadangan atau fallback deterministik
    }
  }
  return null;
}

function consumeExplainRateLimit(request, nowSec) {
  const rawIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const actorKey = `ip:${rawIp.slice(0, 48)}`;
  const windowCutoff = nowSec - AI_RATE_WINDOW_SEC;
  for (const [k, stamps] of aiExplainRates) {
    const fresh = stamps.filter((ts) => ts >= windowCutoff);
    if (fresh.length) aiExplainRates.set(k, fresh);
    else aiExplainRates.delete(k);
  }
  const globalStamps = aiExplainRates.get('global') || [];
  const actorStamps = aiExplainRates.get(actorKey) || [];
  if (globalStamps.length >= AI_RATE_GLOBAL_MAX || actorStamps.length >= AI_RATE_ACTOR_MAX) {
    return false;
  }
  globalStamps.push(nowSec);
  actorStamps.push(nowSec);
  aiExplainRates.set('global', globalStamps);
  aiExplainRates.set(actorKey, actorStamps);
  return true;
}

function summarizeEventsForBrief(rows) {
  const valid = (rows || []).filter((r) => inBbox(r.lat, r.lon));
  let shallow = 0;
  let deep = 0;
  let feltCount = 0;
  let maxEvent = null;
  let latestFelt = null;
  const areaCounts = new Map();

  for (const r of valid) {
    if ((r.depth_km || 0) <= 60) shallow += 1;
    else deep += 1;
    if (r.bmkg_dirasakan) {
      feltCount += 1;
      if (!latestFelt || r.origin_ts > latestFelt.origin_ts) latestFelt = r;
    }
    if (!maxEvent || r.mag > maxEvent.mag || (r.mag === maxEvent.mag && r.origin_ts > maxEvent.origin_ts)) {
      maxEvent = r;
    }
    const area = (r.bmkg_wilayah || r.place || 'Perairan Indonesia').trim();
    areaCounts.set(area, (areaCounts.get(area) || 0) + 1);
  }

  const topAreas = [...areaCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([area, count]) => `${area} (${count})`);

  return { total: valid.length, shallow, deep, feltCount, maxEvent, latestFelt, topAreas };
}

function buildDeterministicBrief(stats) {
  if (!stats.total) {
    return 'Belum ada kejadian gempa tercatat dalam 24 jam terakhir pada katalog aktif. Informasi dan peringatan resmi tetap mengacu pada BMKG InaTEWS.';
  }
  const maxPlace = stats.maxEvent ? stats.maxEvent.bmkg_wilayah || stats.maxEvent.place || 'Indonesia' : 'Indonesia';
  const maxPart = stats.maxEvent
    ? ` Magnitudo terbesar tercatat M${Number(stats.maxEvent.mag).toFixed(1)} di ${maxPlace} pada kedalaman ${Math.round(stats.maxEvent.depth_km)} km.`
    : '';
  const feltPart = stats.feltCount > 0 ? ` Tercatat ${stats.feltCount} kejadian dirasakan menurut BMKG.` : '';
  return `Dalam 24 jam terakhir tercatat ${stats.total} gempa di kawasan Indonesia (${stats.shallow} dangkal <=60 km, ${stats.deep} menengah/dalam >60 km).${maxPart}${feltPart} Pantau info resmi BMKG InaTEWS untuk peringatan aktif.`;
}

function buildDeterministicExplain(row, mt = null) {
  const magStr = `M${Number(row.mag).toFixed(1)}${row.mag_type && row.mag_type !== 'Mw/ML' ? ` (${row.mag_type})` : ''}`;
  const depthNum = Math.round(Number(row.depth_km) || 10);
  const place = row.bmkg_wilayah || row.place || 'Perairan Indonesia';
  const band = depthBandLabel(row.depth_km);
  const depthNote =
    depthNum <= 60
      ? 'Gempa dangkal umumnya dapat menghasilkan guncangan permukaan lebih terasa di sekitar episenter.'
      : 'Karena hiposenter berada pada kedalaman menengah hingga dalam, energi guncangan cenderung lebih tersebar saat mencapai permukaan.';
  const focalSummary = formatFocalSummary(mt);
  const focalNote = focalSummary ? ` Ringkasan mekanisme fokus: ${focalSummary}.` : '';
  const feltNote = row.bmkg_dirasakan ? ` Laporan dirasakan BMKG: ${row.bmkg_dirasakan}.` : '';
  const potensiNote = row.potensi ? ` Keterangan katalog BMKG (bukan peringatan aktif): ${row.potensi}.` : '';
  return `Gempa ${magStr} di ${place} tercatat pada kedalaman ${depthNum} km (${band}). ${depthNote}${focalNote}${feltNote}${potensiNote} Untuk informasi dan peringatan resmi, tetap ikuti BMKG InaTEWS.`;
}

function buildExplainUserPrompt(row, mt = null) {
  const place = row.bmkg_wilayah || row.place || 'Perairan Indonesia';
  const focalSummary = formatFocalSummary(mt);
  const lines = [
    `ID: ${row.id}`,
    `Magnitudo: M${Number(row.mag).toFixed(1)}${row.mag_type && row.mag_type !== 'Mw/ML' ? ` (${row.mag_type})` : ''}`,
    `Kedalaman: ${Math.round(Number(row.depth_km) || 10)} km (${depthBandLabel(row.depth_km)})`,
    `Lokasi: ${place}`,
    `Sumber katalog: ${row.source}`,
    `Dirasakan BMKG: ${row.bmkg_dirasakan || 'tidak ada laporan'}`,
    `Keterangan katalog BMKG (bukan peringatan aktif): ${row.potensi || 'tidak ada'}`
  ];
  if (focalSummary) lines.push(`Mekanisme fokus: ${focalSummary}`);
  return lines.join('\n');
}

async function maybeRefreshAiBrief(env, now, budget) {
  if (!env?.AI || typeof env.AI.run !== 'function' || budget.est_usd >= AI_MONTHLY_CAP_USD) return budget;
  const since = now - 24 * 3600;
  const [prev, detRes] = await Promise.all([
    readMetaJson(env, 'ai_brief_24h'),
    env.DB.prepare(
      'SELECT id, origin_ts, lon, lat, depth_km, mag, place, bmkg_wilayah, bmkg_dirasakan FROM quakes WHERE origin_ts >= ? ORDER BY origin_ts DESC'
    )
      .bind(since)
      .all()
  ]);

  const stats = summarizeEventsForBrief(detRes.results || []);
  if (stats.total === 0) return budget;

  const fingerprint = `${stats.total}:${stats.maxEvent?.id || ''}:${stats.latestFelt?.id || ''}`;
  if (prev?.fingerprint === fingerprint && now - (prev.generated_at || 0) < AI_BRIEF_MAX_AGE_SEC - 600) {
    return budget;
  }

  const significantId = `${stats.maxEvent && stats.maxEvent.mag >= 5.0 ? stats.maxEvent.id : ''}|${stats.latestFelt?.id || ''}`;
  if (prev?.generated_at && now - prev.generated_at < AI_BRIEF_MIN_INTERVAL_SEC && prev.significant_id === significantId) {
    return budget;
  }

  const maxPlace = stats.maxEvent ? stats.maxEvent.bmkg_wilayah || stats.maxEvent.place || 'Indonesia' : '-';
  const latestFeltPlace = stats.latestFelt
    ? `${stats.latestFelt.bmkg_wilayah || stats.latestFelt.place || 'Indonesia'} (M${Number(stats.latestFelt.mag).toFixed(1)}, ${stats.latestFelt.bmkg_dirasakan})`
    : 'tidak ada';
  const userPrompt = [
    `Total gempa 24 jam: ${stats.total}`,
    `Dangkal (<=60 km): ${stats.shallow}, Menengah/dalam (>60 km): ${stats.deep}`,
    `Dirasakan (BMKG): ${stats.feltCount}`,
    stats.maxEvent
      ? `Magnitudo terbesar: M${Number(stats.maxEvent.mag).toFixed(1)}, kedalaman ${Math.round(stats.maxEvent.depth_km)} km, lokasi ${maxPlace}`
      : 'Magnitudo terbesar: -',
    `Dirasakan terbaru: ${latestFeltPlace}`,
    `Wilayah terbanyak: ${stats.topAreas.join(', ') || '-'}`
  ].join('\n');

  const ai = await runWorkersAi(env, BRIEF_SYSTEM_PROMPT, userPrompt, 220);
  if (!ai) return budget;

  const payload = {
    text: ai.text,
    model: ai.model,
    engine: 'workers-ai',
    generated_at: now,
    window_hours: 24,
    total: stats.total,
    significant_id: significantId,
    fingerprint
  };
  await upsertMeta(env.DB, 'ai_brief_24h', payload);
  return addBudgetUsage(budget, 'brief', ai, now);
}

async function maybeRefreshAiDigest7d(env, now, budget) {
  if (!env?.AI || typeof env.AI.run !== 'function' || budget.est_usd >= AI_MONTHLY_CAP_USD) return budget;
  const since = now - 7 * 24 * 3600;
  const [prev, detRes] = await Promise.all([
    readMetaJson(env, 'ai_digest_7d'),
    env.DB.prepare(
      'SELECT id, origin_ts, lon, lat, depth_km, mag, place, bmkg_wilayah, bmkg_dirasakan FROM quakes WHERE origin_ts >= ? ORDER BY origin_ts DESC'
    )
      .bind(since)
      .all()
  ]);

  if (prev?.generated_at && now - prev.generated_at < AI_DIGEST_MIN_INTERVAL_SEC) return budget;

  const rows = detRes.results || [];
  const stats = summarizeEventsForBrief(rows);
  if (stats.total === 0) return budget;

  const m5Count = rows.filter((r) => inBbox(r.lat, r.lon) && (r.mag || 0) >= 5.0).length;
  const fingerprint = `${stats.total}:${stats.shallow}:${stats.deep}:${stats.feltCount}:${m5Count}:${stats.maxEvent?.id || ''}:${stats.latestFelt?.id || ''}`;
  if (prev?.fingerprint === fingerprint) return budget;

  const maxPlace = stats.maxEvent ? stats.maxEvent.bmkg_wilayah || stats.maxEvent.place || 'Indonesia' : '-';
  const userPrompt = [
    `Total gempa 7 hari (168 jam): ${stats.total}`,
    `Dangkal (<=60 km): ${stats.shallow}, Menengah/dalam (>60 km): ${stats.deep}`,
    `Magnitudo >= 5.0: ${m5Count}`,
    `Dirasakan (BMKG): ${stats.feltCount}`,
    stats.maxEvent
      ? `Magnitudo terbesar: M${Number(stats.maxEvent.mag).toFixed(1)}, kedalaman ${Math.round(stats.maxEvent.depth_km)} km, lokasi ${maxPlace}`
      : 'Magnitudo terbesar: -',
    `Wilayah terbanyak: ${stats.topAreas.join(', ') || '-'}`
  ].join('\n');

  const ai = await runWorkersAi(env, DIGEST_7D_SYSTEM_PROMPT, userPrompt, 240);
  if (!ai) return budget;

  const payload = {
    text: ai.text,
    engine: 'workers-ai',
    model: ai.model,
    generated_at: now,
    window_hours: 168,
    total: stats.total,
    fingerprint
  };
  await upsertMeta(env.DB, 'ai_digest_7d', payload);
  return addBudgetUsage(budget, 'digest', ai, now);
}

async function maybePrecomputeExplains(env, now, budget, enrichMap) {
  const raw = await readMetaJson(env, 'ai_explains_v1');
  const map = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  let dirty = false;

  for (const [id, entry] of Object.entries(map)) {
    const refTs = Number(entry?.ts || entry?.generated_at || 0);
    if (!entry?.text || !refTs || now - refTs > AI_EXPLAINS_RETAIN_SEC) {
      delete map[id];
      dirty = true;
    }
  }

  let nextBudget = budget;
  if (env?.AI && typeof env.AI.run === 'function' && nextBudget.est_usd < AI_MONTHLY_CAP_USD) {
    const res = await env.DB.prepare(
      'SELECT id, origin_ts, lon, lat, depth_km, mag, mag_type, source, place, bmkg_wilayah, bmkg_dirasakan, max_mmi, potensi FROM quakes WHERE origin_ts >= ? AND (mag >= 4.8 OR bmkg_dirasakan IS NOT NULL) ORDER BY origin_ts DESC LIMIT 20'
    )
      .bind(now - LIVE_ENRICH_WINDOW_SEC)
      .all();

    const targets = (res.results || [])
      .filter((r) => inBbox(r.lat, r.lon) && !map[r.id])
      .slice(0, 2);

    for (const row of targets) {
      if (nextBudget.est_usd >= AI_MONTHLY_CAP_USD) break;
      const userPrompt = buildExplainUserPrompt(row, enrichMap?.[row.id]?.mt || null);
      const ai = await runWorkersAi(env, EXPLAIN_SYSTEM_PROMPT, userPrompt, 240);
      if (!ai) continue;
      map[row.id] = {
        text: ai.text,
        model: ai.model,
        engine: 'workers-ai',
        generated_at: now,
        ts: row.origin_ts
      };
      nextBudget = addBudgetUsage(nextBudget, 'precompute', ai, now);
      dirty = true;
    }
  }

  const entries = Object.entries(map);
  if (entries.length > AI_EXPLAINS_MAX_ENTRIES) {
    entries.sort((a, b) => Number(b[1]?.ts || b[1]?.generated_at || 0) - Number(a[1]?.ts || a[1]?.generated_at || 0));
    const pruned = Object.fromEntries(entries.slice(0, AI_EXPLAINS_MAX_ENTRIES));
    await upsertMeta(env.DB, 'ai_explains_v1', pruned);
  } else if (dirty) {
    await upsertMeta(env.DB, 'ai_explains_v1', map);
  }

  return nextBudget;
}

function isMatch(a, b, maxSec = 120, maxKm = 95) {
  return (
    Math.abs(a.origin_ts - b.origin_ts) <= maxSec &&
    Math.abs(a.mag - b.mag) <= 0.9 &&
    haversineKm(a.lat, a.lon, b.lat, b.lon) <= maxKm
  );
}

function needsUpsert(prev, next) {
  if (!prev) return true;
  if (prev.source !== next.source) return true;
  if (Math.abs((prev.mag || 0) - next.mag) >= 0.15) return true;
  if (Math.abs((prev.depth_km || 0) - next.depth_km) >= 2.0) return true;
  if ((prev.max_mmi || 0) !== (next.max_mmi || 0)) return true;
  if ((prev.bmkg_dirasakan || '') !== (next.bmkg_dirasakan || '')) return true;
  if ((prev.bmkg_wilayah || '') !== (next.bmkg_wilayah || '')) return true;
  if ((prev.potensi || '') !== (next.potensi || '')) return true;
  return false;
}

async function ingest(env) {
  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  const sinceIso = new Date((now - RETAIN_SECONDS) * 1000).toISOString().slice(0, 19) + 'Z';
  const usgsUrl =
    `${USGS_BASE}?format=geojson&starttime=${sinceIso}` +
    `&minlatitude=${BBOX.minLat}&maxlatitude=${BBOX.maxLat}` +
    `&minlongitude=${BBOX.minLon}&maxlongitude=${BBOX.maxLon}&minmagnitude=2.5&limit=2000`;

  const results = {};
  let okSources = 0;

  try {
    const [existingRes, usgsRes, live30Res, gempaQlRes, autoRes, dirasakanRes, terkiniRes] = await Promise.allSettled([
      db
        .prepare(
          'SELECT id, origin_ts, lat, lon, depth_km, mag, mag_type, source, place, bmkg_wilayah, bmkg_dirasakan, max_mmi, potensi, shakemap, url FROM quakes WHERE origin_ts >= ?'
        )
        .bind(now - RETAIN_SECONDS - 86400)
        .all(),
      fetchJson(usgsUrl),
      fetchText(`${INATEWS_GCS}/live30event.xml`),
      fetchJson(`${INATEWS_GCS}/gempaQL.json`),
      fetchJson(`${BMKG_BASE}/autogempa.json`),
      fetchJson(`${BMKG_BASE}/gempadirasakan.json`),
      fetchJson(`${BMKG_BASE}/gempaterkini.json`)
    ]);

    if (existingRes.status !== 'fulfilled') throw new Error('Cannot read existing catalogue');
    const existingRows = existingRes.value.results || [];
    const existingById = new Map(existingRows.map((r) => [r.id, r]));
    const existingUsgs = existingRows.filter((r) => !r.id.startsWith('bmkg:') && !r.id.startsWith('bmg'));
    const existingBmkgOnly = existingRows.filter((r) => r.id.startsWith('bmkg:') || r.id.startsWith('bmg'));

    const candidateMap = new Map();
    const deleteIds = new Set();

    // 1. Proses USGS ComCat GeoJSON (prioritas ID utama jika tersedia)
    const usgsPool = [];
    if (usgsRes.status === 'fulfilled' && Array.isArray(usgsRes.value?.features)) {
      for (const f of usgsRes.value.features) {
        const p = f.properties || {};
        const [lon, lat, depth] = f.geometry?.coordinates || [];
        if (!inBbox(lat, lon) || !Number.isFinite(p.time) || !Number.isFinite(p.mag)) continue;
        const ts = Math.floor(p.time / 1000);
        const prev = existingById.get(f.id);
        let bmkgMatch = null;
        for (const eb of existingBmkgOnly) {
          if (isMatch({ origin_ts: ts, lat, lon, mag: p.mag }, eb, 120, 95)) {
            if (eb.bmkg_dirasakan || eb.bmkg_wilayah || !bmkgMatch) bmkgMatch = eb;
            deleteIds.add(eb.id);
          }
        }
        const mmi = Math.max(p.mmi ? Math.round(p.mmi) : 0, prev?.max_mmi || 0, bmkgMatch?.max_mmi || 0) || null;
        const hasBmkg = Boolean(prev?.bmkg_wilayah || prev?.bmkg_dirasakan || bmkgMatch);
        const row = {
          id: f.id,
          origin_ts: ts,
          lat: Number(lat.toFixed(4)),
          lon: Number(lon.toFixed(4)),
          depth_km: Number(Math.max(1, depth || 10).toFixed(1)),
          mag: Number((p.mag || 0).toFixed(1)),
          mag_type: p.magType || null,
          source: hasBmkg ? 'BMKG+USGS' : 'USGS',
          place: p.place || null,
          bmkg_wilayah: prev?.bmkg_wilayah || bmkgMatch?.bmkg_wilayah || null,
          bmkg_dirasakan: prev?.bmkg_dirasakan || bmkgMatch?.bmkg_dirasakan || null,
          max_mmi: mmi,
          potensi: prev?.potensi || bmkgMatch?.potensi || null,
          shakemap: prev?.shakemap || bmkgMatch?.shakemap || null,
          url: p.url || null
        };
        candidateMap.set(row.id, row);
        usgsPool.push(row);
      }
      results.USGS = usgsPool.length;
      okSources += 1;
    } else {
      results.USGS = sourceFailure(usgsRes.reason);
    }

    for (const eu of existingUsgs) {
      if (!candidateMap.has(eu.id)) usgsPool.push(eu);
    }

    // 2. Proses BMKG SeisComP real-time (gempaQL 7h + live30event 24j terbaru)
    const seisById = new Map();
    let seisCount = 0;
    if (gempaQlRes.status === 'fulfilled' && Array.isArray(gempaQlRes.value?.features)) {
      for (const r of parseGempaQl(gempaQlRes.value)) {
        seisById.set(r.id, r);
      }
      results.BMKG_gempaQL = seisById.size;
      okSources += 1;
    } else {
      results.BMKG_gempaQL = sourceFailure(gempaQlRes.reason);
    }

    if (live30Res.status === 'fulfilled' && /<Infogempa(?:\s|\/?>)/i.test(live30Res.value)) {
      const liveRows = parseLive30Xml(live30Res.value);
      for (const r of liveRows) {
        seisById.set(r.id, r);
      }
      results.BMKG_live30 = liveRows.length;
      okSources += 1;
    } else {
      results.BMKG_live30 = sourceFailure(live30Res.reason);
    }

    for (const bmg of seisById.values()) {
      seisCount += 1;
      const usgsHit = usgsPool.find((u) => isMatch(bmg, u, 90, 85));
      if (usgsHit) {
        const merged = {
          ...usgsHit,
          source: 'BMKG+USGS',
          place: usgsHit.place || bmg.place
        };
        candidateMap.set(merged.id, merged);
        if (existingById.has(bmg.id)) deleteIds.add(bmg.id);
      } else {
        const prev = existingById.get(bmg.id);
        candidateMap.set(bmg.id, {
          ...bmg,
          source: prev?.bmkg_dirasakan || prev?.bmkg_wilayah ? 'BMKG' : 'BMKG-RT',
          bmkg_wilayah: prev?.bmkg_wilayah || null,
          bmkg_dirasakan: prev?.bmkg_dirasakan || null,
          max_mmi: prev?.max_mmi || null,
          potensi: prev?.potensi || null,
          shakemap: prev?.shakemap || null
        });
      }
    }
    results.BMKG_SeisComP_unique = seisCount;

    // 3. Gabungkan BMKG Dirasakan / Autogempa / Terkini (advisory resmi dengan MMI & status tsunami)
    const bmkgRaw = [];
    let bmkgAdvOk = 0;
    for (const [label, resObj] of [
      ['BMKG_auto', autoRes],
      ['BMKG_dirasakan', dirasakanRes],
      ['BMKG_terkini', terkiniRes]
    ]) {
      if (resObj.status === 'fulfilled' && resObj.value?.Infogempa &&
          typeof resObj.value.Infogempa === 'object' && 'gempa' in resObj.value.Infogempa) {
        const g = resObj.value?.Infogempa?.gempa;
        const arr = Array.isArray(g) ? g : g ? [g] : [];
        let parsedCount = 0;
        for (const item of arr) {
          const parsed = parseBmkgAdvisory(item);
          if (parsed) {
            bmkgRaw.push(parsed);
            parsedCount += 1;
          }
        }
        results[label] = parsedCount;
        bmkgAdvOk += 1;
      } else {
        results[label] = sourceFailure(resObj.reason);
      }
    }
    if (bmkgAdvOk > 0) okSources += 1;

    const bmkgMerged = [];
    for (const b of bmkgRaw) {
      const hit = bmkgMerged.find(
        (m) => Math.abs(m.origin_ts - b.origin_ts) <= 15 && haversineKm(m.lat, m.lon, b.lat, b.lon) <= 15
      );
      if (hit) {
        hit.bmkg_wilayah = hit.bmkg_wilayah || b.bmkg_wilayah;
        if (b.bmkg_dirasakan && (!hit.bmkg_dirasakan || b.bmkg_dirasakan.length > hit.bmkg_dirasakan.length)) {
          hit.bmkg_dirasakan = b.bmkg_dirasakan;
        }
        hit.max_mmi = Math.max(hit.max_mmi || 0, b.max_mmi || 0) || null;
        hit.potensi = hit.potensi || b.potensi;
        hit.shakemap = hit.shakemap || b.shakemap;
      } else {
        bmkgMerged.push({ ...b });
      }
    }

    const searchPool = [...candidateMap.values()];
    for (const eu of existingUsgs) {
      if (!candidateMap.has(eu.id)) searchPool.push(eu);
    }

    for (const b of bmkgMerged) {
      // Utamakan cocokkan ke ID USGS dahulu agar fusi sempurna, barulah ke event bmg... SeisComP
      let best = null;
      let bestScore = Infinity;
      for (const c of searchPool) {
        if (!isMatch(b, c, 120, 95)) continue;
        const usgsBonus = !c.id.startsWith('bmg') ? 0 : 15;
        const score = haversineKm(b.lat, b.lon, c.lat, c.lon) + Math.abs(b.origin_ts - c.origin_ts) * 0.25 + usgsBonus;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best) {
        const merged = {
          ...best,
          source: best.id.startsWith('bmg') ? 'BMKG' : 'BMKG+USGS',
          bmkg_wilayah: b.bmkg_wilayah || best.bmkg_wilayah,
          bmkg_dirasakan: b.bmkg_dirasakan || best.bmkg_dirasakan,
          max_mmi: Math.max(best.max_mmi || 0, b.max_mmi || 0) || null,
          potensi: b.potensi || best.potensi,
          shakemap: b.shakemap || best.shakemap
        };
        candidateMap.set(merged.id, merged);
        for (const eb of existingBmkgOnly) {
          if (eb.id.startsWith('bmkg:') && isMatch(b, eb, 120, 95)) deleteIds.add(eb.id);
        }
      } else {
        const id = `bmkg:${b.origin_ts}:${b.lat.toFixed(2)}:${b.lon.toFixed(2)}`;
        candidateMap.set(id, {
          id,
          origin_ts: b.origin_ts,
          lat: b.lat,
          lon: b.lon,
          depth_km: b.depth_km,
          mag: b.mag,
          mag_type: null,
          source: 'BMKG',
          place: b.bmkg_wilayah,
          bmkg_wilayah: b.bmkg_wilayah,
          bmkg_dirasakan: b.bmkg_dirasakan,
          max_mmi: b.max_mmi,
          potensi: b.potensi,
          shakemap: b.shakemap,
          url: null
        });
      }
    }

    // 4. Filter diff-only agar hemat kuota write D1 (hanya baris baru atau yang atributnya berubah)
    const changedRows = [];
    for (const row of candidateMap.values()) {
      if (deleteIds.has(row.id)) continue;
      if (needsUpsert(existingById.get(row.id), row)) {
        changedRows.push(row);
      }
    }

    const stmts = [];
    for (let i = 0; i < changedRows.length; i += ROWS_PER_INSERT) {
      const chunk = changedRows.slice(i, i + ROWS_PER_INSERT);
      const placeholders = chunk.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',');
      const params = chunk.flatMap((r) => [
        r.id,
        r.origin_ts,
        r.lat,
        r.lon,
        r.depth_km,
        r.mag,
        r.mag_type,
        r.source,
        r.place,
        r.bmkg_wilayah,
        r.bmkg_dirasakan,
        r.max_mmi,
        r.potensi,
        r.shakemap,
        r.url
      ]);
      stmts.push(
        db
          .prepare(
            `INSERT INTO quakes (id,origin_ts,lat,lon,depth_km,mag,mag_type,source,place,bmkg_wilayah,bmkg_dirasakan,max_mmi,potensi,shakemap,url)
             VALUES ${placeholders}
             ON CONFLICT(id) DO UPDATE SET
               origin_ts=excluded.origin_ts,
               lat=excluded.lat,
               lon=excluded.lon,
               depth_km=excluded.depth_km,
               mag=excluded.mag,
               mag_type=excluded.mag_type,
               source=excluded.source,
               place=COALESCE(excluded.place, quakes.place),
               bmkg_wilayah=COALESCE(excluded.bmkg_wilayah, quakes.bmkg_wilayah),
               bmkg_dirasakan=COALESCE(excluded.bmkg_dirasakan, quakes.bmkg_dirasakan),
               max_mmi=COALESCE(MAX(quakes.max_mmi, excluded.max_mmi), excluded.max_mmi, quakes.max_mmi),
               potensi=COALESCE(excluded.potensi, quakes.potensi),
               shakemap=COALESCE(excluded.shakemap, quakes.shakemap),
               url=COALESCE(excluded.url, quakes.url)`
          )
          .bind(...params)
      );
    }

    for (const delId of deleteIds) {
      stmts.push(db.prepare('DELETE FROM quakes WHERE id=?').bind(delId));
    }

    const attemptPayload = {
      at: Math.floor(Date.now() / 1000),
      ok: okSources > 0,
      ok_sources: okSources,
      total: candidateMap.size,
      written: changedRows.length,
      deleted: deleteIds.size,
      sources: results
    };
    stmts.push(
      db
        .prepare("INSERT INTO meta (key,value) VALUES ('last_attempt',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .bind(JSON.stringify(attemptPayload))
    );

    if (okSources > 0) {
      stmts.push(
        db.prepare('DELETE FROM quakes WHERE origin_ts < ?').bind(now - RETAIN_SECONDS),
        db
          .prepare("INSERT INTO meta (key,value) VALUES ('last_ingest',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
          .bind(
            JSON.stringify({
              at: attemptPayload.at,
              total: candidateMap.size,
              written: changedRows.length,
              ok_sources: okSources,
              sources: results
            })
          )
      );
    }

    for (let i = 0; i < stmts.length; i += 40) {
      await db.batch(stmts.slice(i, i + 40));
    }

    if (okSources > 0) {
      const enrichMap = await enrichRecentEvents(env, attemptPayload.at).catch(() => ({}));
      const rawBudget = await readMetaJson(env, 'ai_budget_v1');
      let budget = normalizeBudget(rawBudget, attemptPayload.at);
      const startCalls = budget.calls;
      budget = await maybeRefreshAiBrief(env, attemptPayload.at, budget).catch(() => budget);
      budget = await maybeRefreshAiDigest7d(env, attemptPayload.at, budget).catch(() => budget);
      budget = await maybePrecomputeExplains(env, attemptPayload.at, budget, enrichMap).catch(() => budget);
      if (budget.calls !== startCalls || (rawBudget && rawBudget.month !== budget.month)) {
        await upsertMeta(env.DB, 'ai_budget_v1', budget).catch(() => {});
      }
      await purgeCache();
    }
    return attemptPayload;
  } catch {
    await recordIngestFailure(db, 'ingest_error');
    throw new Error('Quake ingest failed');
  }
}

async function quakes(url, env, ctx) {
  const hours = snapHours(url.searchParams.get('hours'));
  const cache = caches.default;
  const cacheKey = quakeCacheRequest(hours);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const now = Math.floor(Date.now() / 1000);
  const since = now - hours * 3600;
  const [last, attempt, aiBrief, enrichMap, detRes] = await Promise.all([
    readMetaJson(env, 'last_ingest'),
    readMetaJson(env, 'last_attempt'),
    readMetaJson(env, 'ai_brief_24h'),
    readMetaJson(env, 'live_enrich_v1'),
    env.DB.prepare(
      'SELECT id, origin_ts, lon, lat, depth_km, mag, mag_type, source, place, bmkg_wilayah, bmkg_dirasakan, max_mmi, potensi, shakemap, url FROM quakes WHERE origin_ts >= ? ORDER BY origin_ts DESC'
    ).bind(since).all()
  ]);

  const events = (detRes.results || [])
    .filter((r) => inBbox(r.lat, r.lon))
    .map((r) => {
      const enr = enrichMap && typeof enrichMap === 'object' ? enrichMap[r.id] : null;
      return {
        id: r.id,
        ts: r.origin_ts,
        lon: r.lon,
        lat: r.lat,
        depth: r.depth_km,
        mag: r.mag,
        magType: r.mag_type === 'Mw/ML' ? null : r.mag_type,
        src: r.source,
        place: r.bmkg_wilayah || r.place || 'Perairan Indonesia',
        usgsPlace: r.place,
        felt: r.bmkg_dirasakan,
        mmi: r.max_mmi,
        potensi: r.potensi,
        shakemap: r.shakemap,
        url: r.url,
        mt: enr?.mt || null,
        pager: enr?.pager || null,
        emscFelt: enr?.emscFelt || null
      };
    });

  const health = describeIngest(last, attempt, SOURCES, STALE_SECONDS, now);
  const brief =
    aiBrief && aiBrief.text && now - (aiBrief.generated_at || 0) < AI_BRIEF_MAX_AGE_SEC
      ? {
          text: aiBrief.text,
          generated_at: aiBrief.generated_at,
          model: aiBrief.model || null,
          engine: aiBrief.engine || 'workers-ai'
        }
      : null;

  const resp = json(
    {
      generated_at: now,
      last_ingest: publicRun(last, SOURCES),
      last_attempt: publicRun(attempt, SOURCES),
      health,
      hours,
      brief,
      events
    },
    200,
    health.state === 'unavailable' ? 0 : 60
  );
  if (health.state !== 'unavailable') ctx.waitUntil(cache.put(cacheKey, resp.clone()));
  return resp;
}

async function briefHandler(env, ctx) {
  const cache = caches.default;
  const cacheKey = briefCacheRequest();
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const now = Math.floor(Date.now() / 1000);
  const [stored, digestStored] = await Promise.all([
    readMetaJson(env, 'ai_brief_24h'),
    readMetaJson(env, 'ai_digest_7d')
  ]);
  const digest_7d = digestStored?.text
    ? {
        text: digestStored.text,
        engine: digestStored.engine || 'workers-ai',
        model: digestStored.model || null,
        generated_at: digestStored.generated_at || null,
        window_hours: 168
      }
    : null;

  if (stored?.text && now - (stored.generated_at || 0) < AI_BRIEF_MAX_AGE_SEC) {
    const resp = json(
      {
        engine: stored.engine || 'workers-ai',
        model: stored.model || null,
        generated_at: stored.generated_at,
        window_hours: 24,
        text: stored.text,
        digest_7d
      },
      200,
      300
    );
    ctx.waitUntil(cache.put(cacheKey, resp.clone()));
    return resp;
  }

  const since = now - 24 * 3600;
  const detRes = await env.DB.prepare(
    'SELECT id, origin_ts, lon, lat, depth_km, mag, place, bmkg_wilayah, bmkg_dirasakan FROM quakes WHERE origin_ts >= ? ORDER BY origin_ts DESC'
  )
    .bind(since)
    .all();
  const stats = summarizeEventsForBrief(detRes.results || []);
  return json(
    {
      engine: 'deterministic',
      model: null,
      generated_at: now,
      window_hours: 24,
      text: buildDeterministicBrief(stats),
      digest_7d
    },
    200,
    60
  );
}

async function explainQuake(request, url, env, ctx) {
  const id = (url.searchParams.get('id') || '').trim();
  if (!EVENT_ID_RX.test(id)) return json({ error: 'invalid id' }, 400);

  const cache = caches.default;
  const cacheKey = explainCacheRequest(id);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const [row, explainsMap, budgetRaw, enrichMap] = await Promise.all([
    env.DB.prepare(
      'SELECT id, origin_ts, lon, lat, depth_km, mag, mag_type, source, place, bmkg_wilayah, bmkg_dirasakan, max_mmi, potensi FROM quakes WHERE id = ?'
    )
      .bind(id)
      .first(),
    readMetaJson(env, 'ai_explains_v1'),
    readMetaJson(env, 'ai_budget_v1'),
    readMetaJson(env, 'live_enrich_v1')
  ]);
  if (!row) return json({ error: 'not found' }, 404);

  const precomputed = explainsMap && typeof explainsMap === 'object' ? explainsMap[row.id] : null;
  if (precomputed?.text) {
    const resp = json(
      {
        id: row.id,
        engine: precomputed.engine || 'workers-ai',
        model: precomputed.model || null,
        text: precomputed.text,
        precomputed: true
      },
      200,
      AI_EXPLAIN_TTL_SEC
    );
    ctx.waitUntil(cache.put(cacheKey, resp.clone()));
    return resp;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const mt = enrichMap && typeof enrichMap === 'object' ? enrichMap[row.id]?.mt || null : null;
  const fallbackText = buildDeterministicExplain(row, mt);
  const budget = normalizeBudget(budgetRaw, nowSec);
  if (budget.est_usd >= AI_MONTHLY_CAP_USD) {
    return json(
      {
        id: row.id,
        engine: 'deterministic',
        model: null,
        text: fallbackText,
        budget_guarded: true
      },
      200,
      120
    );
  }

  let ai = null;
  if (env?.AI && typeof env.AI.run === 'function' && consumeExplainRateLimit(request, nowSec)) {
    const userPrompt = buildExplainUserPrompt(row, mt);
    ai = await runWorkersAi(env, EXPLAIN_SYSTEM_PROMPT, userPrompt, 240);
  }

  const resp = json(
    {
      id: row.id,
      engine: ai ? 'workers-ai' : 'deterministic',
      model: ai ? ai.model : null,
      text: ai ? ai.text : fallbackText
    },
    200,
    ai ? AI_EXPLAIN_TTL_SEC : 120
  );
  if (ai) ctx.waitUntil(cache.put(cacheKey, resp.clone()));
  return resp;
}

const ESRI_TILE_SERVICES = {
  dark: 'Canvas/World_Dark_Gray_Base',
  dark_ref: 'Canvas/World_Dark_Gray_Reference',
  light: 'Canvas/World_Light_Gray_Base',
  light_ref: 'Canvas/World_Light_Gray_Reference',
  esri: 'World_Imagery'
};

function tileUpstreamUrls(style, z, x, y) {
  const service = ESRI_TILE_SERVICES[style];
  return service ? [`https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/${z}/${y}/${x}`] : [];
}

async function proxyTile(request, url, match, ctx) {
  const [, style, zRaw, xRaw, yRaw, ext] = match;
  const z = Number(zRaw);
  const x = Number(xRaw);
  const y = Number(yRaw);
  const limit = 2 ** z;
  if (
    !Number.isInteger(z) ||
    z < 0 ||
    z > 16 ||
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(y) ||
    x < 0 ||
    x >= limit ||
    y < 0 ||
    y >= limit
  ) {
    return json({ error: 'not found' }, 404);
  }

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}${url.pathname}?v=2`, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    if (request.method === 'HEAD') {
      return new Response(null, { status: cached.status, headers: cached.headers });
    }
    return cached;
  }

  let upstreamRes = null;
  let lastStatus = 502;
  for (const target of tileUpstreamUrls(style, z, x, y)) {
    try {
      const res = await fetch(target, {
        headers: TILE_HEADERS,
        signal: AbortSignal.timeout(5000)
      });
      const ct = res.headers.get('content-type') || '';
      if (res.status === 200 && !ct.includes('text/html')) {
        upstreamRes = res;
        break;
      }
      lastStatus = res.status === 404 ? 404 : 502;
      await res.body?.cancel();
    } catch {
      lastStatus = 502;
    }
  }

  if (!upstreamRes) {
    return new Response('Tile unavailable', {
      status: lastStatus === 404 ? 404 : 502,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*'
      }
    });
  }

  const headers = new Headers({
    'Content-Type': upstreamRes.headers.get('content-type') || (ext === 'jpg' ? 'image/jpeg' : 'image/png'),
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*'
  });

  if (request.method === 'HEAD') {
    await upstreamRes.body?.cancel();
    return new Response(null, { status: 200, headers });
  }

  const out = new Response(upstreamRes.body, { status: 200, headers });
  ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 308);
    }
    if (isScannerProbePath(url.pathname)) {
      return new Response('Not Found', {
        status: 404,
        headers: securityHeaders(new Headers({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }))
      });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    try {
      if (url.pathname === '/api/quakes') return await quakes(url, env, ctx);
      if (url.pathname === '/api/brief') return await briefHandler(env, ctx);
      if (url.pathname === '/api/explain') return await explainQuake(request, url, env, ctx);
      if (url.pathname === '/api/status') {
        const now = Math.floor(Date.now() / 1000);
        const [count, last, attempt, budgetRaw, enrichMap] = await Promise.all([
          env.DB.prepare('SELECT COUNT(*) AS n FROM quakes').first(),
          readMetaJson(env, 'last_ingest'),
          readMetaJson(env, 'last_attempt'),
          readMetaJson(env, 'ai_budget_v1'),
          readMetaJson(env, 'live_enrich_v1')
        ]);
        const budget = normalizeBudget(budgetRaw, now);
        const enriched_mt =
          enrichMap && typeof enrichMap === 'object'
            ? Object.values(enrichMap).filter((e) => e && e.mt).length
            : 0;
        return json({
          last_ingest: publicRun(last, SOURCES),
          last_attempt: publicRun(attempt, SOURCES),
          health: describeIngest(last, attempt, SOURCES, STALE_SECONDS, now),
          stored: count.n,
          ai_budget: {
            month: budget.month,
            calls: budget.calls,
            est_neurons: budget.est_neurons,
            est_usd: budget.est_usd,
            cap_usd: AI_MONTHLY_CAP_USD,
            pct_of_5usd: Number(((budget.est_usd / 5) * 100).toFixed(2)),
            guarded: budget.est_usd >= AI_MONTHLY_CAP_USD
          },
          enriched_mt
        }, 200, 30);
      }
      const tileMatch = url.pathname.match(TILE_ROUTE_RX);
      if (tileMatch) return await proxyTile(request, url, tileMatch, ctx);
      if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: 'server error' }, 500);
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    securityHeaders(out.headers);
    const ct = out.headers.get('content-type') || '';
    if (res.status === 200 || res.status === 304) {
      if (url.pathname.startsWith('/_astro/') || url.pathname.startsWith('/fonts/')) {
        out.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (url.pathname.startsWith('/data/penampang/') || url.pathname.endsWith('.geojson')) {
        out.headers.set('Cache-Control', 'public, max-age=86400');
      } else if (ct.includes('text/html')) {
        out.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
      }
    }
    return out;
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(withIngestLease(env.DB, () => ingest(env)));
  }
};
