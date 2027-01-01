# quake.transbulent.id — Technical Contract (v2.0)

Status: Authoritative interface, security, storage, and cost contract  
Implementation files: `worker/index.js`, `worker/sentinel-ingest.js`, `worker/schema.sql`, `wrangler.toml.example`  
Companion docs: [DESIGN-PRINCIPLES.md](DESIGN-PRINCIPLES.md), [GOAL.md](GOAL.md), [SECURITY.md](../SECURITY.md)

---

## 1. Runtime & Deployment Topology

| Parameter | Value |
| --- | --- |
| Worker name | `quake-id` |
| Entry point | `worker/index.js` |
| Config | `wrangler.toml.example` |
| Compatibility date | `2026-01-01` |
| Routes | `quake.transbulent.id/*` (`zone_name = "example.org"`), `quake.transbulent.id` (`custom_domain = true`) |
| `workers_dev` / `preview_urls` | `false` / `false` |
| Assets binding | `ASSETS` (`./dist`, `run_worker_first = true`, `not_found_handling = "404-page"`) |
| D1 binding | `DB` (`quake-id`, id `00000000-0000-0000-0000-000000000000`) |
| AI binding | `AI` (Cloudflare Workers AI) |
| Cron trigger | `*/5 * * * *` (5-minute ingest cadence, guarded by 20-minute D1 lease `scheduled_ingest_lease`) |
| Geographic bbox | `lon: [94.0, 141.2]`, `lat: [-11.8, 7.0]` |
| Retention / Stale thresholds | `RETAIN_SECONDS = 2592000` (30 days), `STALE_SECONDS = 600` (10 min) |
| Edge Cache API version | `CACHE_VER = 5` (bumped in v2.0 for `mt`/`pager`/`emscFelt` fields; prior P0 baseline was `4`) |

Active catalog source keys (`SOURCES`): `USGS`, `BMKG_live30`, `BMKG_gempaQL`, `BMKG_auto`, `BMKG_dirasakan`, `BMKG_terkini`.

---

## 2. Public HTTP API Contract

**Global invariants:**
- Only `GET` and `HEAD` are accepted on public routes; other methods return `405 Method Not Allowed` with `Allow: GET, HEAD`.
- Plain `http://` redirects to `https://` with `308 Permanent Redirect`.
- **Zero side effects on reads:** `GET` and `HEAD` never write to D1, never claim the ingest lease, and never trigger upstream catalog ingest.
- Unknown `/api/*` paths return `404` `{ "error": "not found" }`.
- Unhandled server errors return `500` `{ "error": "server error" }`.
- No API response may ever contain `tsunami` (from USGS or legacy D1 columns).

### 2.1 `GET /api/quakes?hours=24|72|168|720`

`hours` snaps upward to the nearest bucket in `VALID_HOURS = [24, 72, 168, 720]` (default `24`). Cached in Cloudflare Edge Cache API (`caches.default`) per snapped bucket.

```json
{
  "generated_at": 1767270000,
  "last_ingest": { "at": 1767269940, "ok": true, "ok_sources": 4, "total": 1820, "written": 6, "deleted": 0, "sources": { "USGS": 410, "BMKG_live30": 30, "BMKG_gempaQL": 180, "BMKG_auto": 1, "BMKG_dirasakan": 15, "BMKG_terkini": 15 } },
  "last_attempt": { "at": 1767269940, "ok": true, "ok_sources": 4, "total": 1820, "written": 6, "deleted": 0, "sources": { "USGS": 410, "BMKG_live30": 30, "BMKG_gempaQL": 180, "BMKG_auto": 1, "BMKG_dirasakan": 15, "BMKG_terkini": 15 } },
  "health": {
    "state": "ready",
    "checked_at": 1767269940,
    "last_good_at": 1767269940,
    "last_check_failed": false,
    "sources": { "USGS": "ok", "BMKG_live30": "ok", "BMKG_gempaQL": "ok", "BMKG_auto": "ok", "BMKG_dirasakan": "ok", "BMKG_terkini": "ok" }
  },
  "hours": 24,
  "brief": {
    "text": "...",
    "generated_at": 1767269940,
    "model": "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    "engine": "workers-ai"
  },
  "events": [
    {
      "id": "us7000abcd",
      "ts": 1767268123,
      "lon": 122.4512,
      "lat": -1.2345,
      "depth": 18.4,
      "mag": 5.4,
      "magType": "mww",
      "src": "BMKG+USGS",
      "place": "Kab. Donggala, Sulawesi Tengah",
      "usgsPlace": "45 km N of Palu, Indonesia",
      "felt": "III-IV Palu, II-III Donggala",
      "mmi": 4,
      "potensi": "Tidak berpotensi tsunami",
      "shakemap": "20260101123456.mmi.jpg",
      "url": "https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd",
      "mt": {
        "np1": { "strike": 350.2, "dip": 65.4, "rake": -12.1 },
        "np2": { "strike": 85.3, "dip": 79.0, "rake": -155.0 },
        "mrr": -1.1e17,
        "mtt": 0.4e17,
        "mpp": 0.7e17,
        "mrt": 0.3e17,
        "mrp": -0.2e17,
        "mtp": 0.9e17,
        "src": "USGS"
      },
      "pager": "green",
      "emscFelt": 14
    }
  ]
}
```

- Backward-compatible v2.0 additions per event: `mt` (`object | null`), `pager` (`'green' | 'yellow' | 'orange' | 'red' | null`), `emscFelt` (`number | null`).
- `magType` strips placeholder `'Mw/ML'` to `null`.
- `brief` is `null` if no stored 24h brief is younger than `AI_BRIEF_MAX_AGE_SEC` (`21600 s`).
- `health.state` is `'ready' | 'partial' | 'stale' | 'unavailable'`. Cold start returns HTTP `200` with `health.state: "unavailable"` and `Cache-Control: no-store`.
- Cache: `public, max-age=60` when `health.state !== 'unavailable'`; `no-store` when unavailable.

### 2.2 `GET /api/brief`

Returns the 24-hour brief plus the optional cron-generated 7-day tectonic digest (`digest_7d`). **Never invokes Workers AI on `GET`.**

```json
{
  "engine": "workers-ai",
  "model": "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
  "generated_at": 1767269940,
  "window_hours": 24,
  "text": "...",
  "digest_7d": {
    "text": "...",
    "engine": "workers-ai",
    "model": "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    "generated_at": 1767260000,
    "window_hours": 168
  }
}
```

- If `ai_brief_24h` is missing or older than `6h`, returns `engine: "deterministic"`, `model: null`, computed synchronously from D1 24h events (`Cache-Control: public, max-age=60`).
- Stored AI brief is cached `public, max-age=300` in Edge Cache API.
- `digest_7d` is `null` when unavailable or stale.

### 2.3 `GET /api/explain?id=<event_id>`

- Validates `id` against `^[A-Za-z0-9._:-]{2,64}$`; returns `400` `{ "error": "invalid id" }` if invalid, `404` `{ "error": "not found" }` if missing from D1.
- Resolution order (zero D1 writes on `GET`):
  1. Edge Cache API (`caches.default`, key includes `CACHE_VER` and `id`).
  2. Read `meta.ai_explains_v1[id]`: if present, return immediately with `engine: "workers-ai"`, `precomputed: true`, cached `public, max-age=86400`.
  3. Read `meta.ai_budget_v1`: if `est_usd >= 3.50`, skip AI and return deterministic template with `engine: "deterministic"`, `budget_guarded: true` (`max-age=120`).
  4. Apply in-memory rate limit (`AI_RATE_GLOBAL_MAX = 20`, `AI_RATE_ACTOR_MAX = 5` per `AI_RATE_WINDOW_SEC = 600 s`). If allowed and `env.AI` exists, call `runWorkersAi` (`max_tokens = 240`), cache `86400 s` on success; otherwise return deterministic fallback (`max-age=120`).

```json
{
  "id": "us7000abcd",
  "engine": "workers-ai",
  "model": "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
  "text": "...",
  "precomputed": true,
  "budget_guarded": false
}
```

### 2.4 `GET /api/status`

Read-only operational telemetry (`Cache-Control: public, max-age=30`).

```json
{
  "last_ingest": { "at": 1767269940, "ok": true, "ok_sources": 4, "total": 1820, "written": 6, "deleted": 0, "sources": {} },
  "last_attempt": { "at": 1767269940, "ok": true, "ok_sources": 4, "total": 1820, "written": 6, "deleted": 0, "sources": {} },
  "health": { "state": "ready", "checked_at": 1767269940, "last_good_at": 1767269940, "last_check_failed": false, "sources": {} },
  "stored": 1820,
  "enriched_mt": 14,
  "ai_budget": {
    "month": "2027-01",
    "calls": 18,
    "est_neurons": 41200,
    "est_usd": 0,
    "cap_usd": 3.5,
    "pct_of_5usd": 0,
    "guarded": false
  }
}
```

`sources` values in `health` are normalized by `describeIngest()` to `'ok' | 'empty' | 'unavailable'`. Raw upstream error strings stored historically in D1 are scrubbed by `publicRun()` to `'timeout' | 'upstream_error'`.

### 2.5 `GET|HEAD /api/tiles/{style}/{z}/{x}/{y}.{ext}`

- `style` in `dark | dark_ref | light | light_ref | esri` (Esri ArcGIS REST basemaps).
- `ext` in `png | jpg`.
- Bounds: integer `z` in `[0, 16]`, `0 <= x, y < 2^z` (else `404`).
- Timeout: `5000 ms`. Rejects `text/html` upstream error bodies.
- Success headers: `Cache-Control: public, max-age=86400`, `X-Content-Type-Options: nosniff`, `Access-Control-Allow-Origin: *`.
- Failure: `404` or `502` with `Cache-Control: no-store`.

---

## 3. Caching, Security Headers & CSP

### 3.1 HTTP Cache-Control Matrix

| Route / Resource | Condition | `Cache-Control` |
| --- | --- | --- |
| `/_astro/*`, `/fonts/*` | `200` / `304` | `public, max-age=31536000, immutable` |
| `/data/penampang/*`, `*.geojson` | `200` / `304` | `public, max-age=86400` |
| `text/html` pages | `200` / `304` | `public, max-age=0, must-revalidate` |
| `/api/tiles/*` | `200` | `public, max-age=86400` |
| `/api/quakes` | `health.state !== 'unavailable'` | `public, max-age=60` |
| `/api/quakes` | `health.state === 'unavailable'` | `no-store` |
| `/api/brief` | stored AI brief / deterministic | `public, max-age=300` / `public, max-age=60` |
| `/api/explain` | cached AI or precomputed / fallback | `public, max-age=86400` / `public, max-age=120` |
| `/api/status` | `200` | `public, max-age=30` |
| Scanner probes, `4xx`/`5xx` JSON | any | `no-store` (`+ X-Robots-Tag: noindex`) |

### 3.2 Security Headers

Applied to all JSON API responses, scanner probe `404`s, and static asset responses:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: geolocation=(self), camera=(), microphone=()`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`
- `Strict-Transport-Security: max-age=31536000`
- `X-Robots-Tag: noindex` on all JSON API responses and scanner probe `404`s.

### 3.3 Content Security Policy (v2.0)

```text
default-src 'self';
script-src 'self' https://static.cloudflareinsights.com;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https://tiles.openfreemap.org https://s3.amazonaws.com https://server.arcgisonline.com https://*.basemaps.cartocdn.com https://tile.openstreetmap.org;
connect-src 'self' https://tiles.openfreemap.org https://s3.amazonaws.com https://server.arcgisonline.com https://*.basemaps.cartocdn.com https://tile.openstreetmap.org https://cloudflareinsights.com wss://www.seismicportal.eu;
font-src 'self';
worker-src 'self' blob:;
child-src blob:;
frame-ancestors 'none';
base-uri 'none';
form-action 'none'
```

Notes:
- `font-src 'self'` strictly permits only self-hosted fonts under `/fonts/*.woff2`.
- `style-src 'self' 'unsafe-inline'` is retained solely for MapLibre GL runtime positioning styles (source `.astro` templates remain strictly zero inline `style=""`).
- `wss://www.seismicportal.eu` is added in v2.0 for optional client-side EMSC live event push.

### 3.4 Scanner Probe Shield (`isScannerProbePath`)

Executed immediately after HTTP->HTTPS redirect and before `/api/*` or `env.ASSETS.fetch`. Returns `404 Not Found` (`Cache-Control: no-store`, `X-Robots-Tag: noindex`, full security headers) for:
- Null bytes (`\0`), backslashes (`\`), or malformed percent-encoding.
- Dotenv files: `.env`, `.env.*`, `.env-*`, `.env_*`.
- Sensitive/script/archive/config extensions: `.php*`, `.phtml`, `.phar`, `.asp`, `.aspx`, `.jsp`, `.jspx`, `.cgi`, `.pl`, `.py`, `.sh`, `.sql`, `.sqlite*`, `.dump`, `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.tgz`, `.bz2`, `.xz`, `.bak`, `.old`, `.orig`, `.save`, `.swp`, `.swo`, `.log`, `.yml`, `.yaml`, `.ini`, `.conf`, `.config`.
- Common probe prefixes: `/wp-admin`, `/wp-content`, `/wp-includes`, `/wp-json`, `/wp-login`, `/wp-config`, `/wp-cron`, `/wp-signup`, `/wp-trackback`, `/wordpress`, `/xmlrpc.php`, `/phpmyadmin`, `/pma`, `/adminer`, `/cgi-bin`, `/vendor/`, `/___proxy_subdomain`, `/livewire/`, `/telescope`, `/_profiler`, `/actuator`, `/server-status`, `/admin/login`, `/.git`, `/.svn`, `/.hg`, `/.aws`, `/.ssh`, `/.docker`, `/.vscode`, `/.DS_Store`.


---

## 4. D1 Schema & `meta` Key Contract

No breaking migrations to `worker/schema.sql` are permitted in v2.0.

### 4.1 `quakes` Table

Existing columns: `id` (PK), `origin_ts` (indexed), `lat`, `lon`, `depth_km`, `mag`, `mag_type`, `source`, `place`, `bmkg_wilayah`, `bmkg_dirasakan`, `max_mmi`, `potensi`, `tsunami` (legacy column — **never selected, written, or emitted**), `shakemap`, `url`.

Write pattern: cron only, diff-only upsert (`needsUpsert`), `ROWS_PER_INSERT = 5` (`5 x 15 = 75` bound params `< 100` D1 limit), committed in batches of up to `40` statements. Records older than `30 days` are pruned after a successful ingest (`okSources > 0`).

### 4.2 `meta` Key-Value Contract (`key TEXT PRIMARY KEY, value TEXT NOT NULL`)

| Key | Writer | Reader(s) | Shape / Semantics | Retention / Bounds |
| --- | --- | --- | --- | --- |
| `last_ingest` | Cron (`ingest`, when `okSources > 0`) | `/api/quakes`, `/api/status` | `{ at, total, written, ok_sources, sources }` | Overwritten in place |
| `last_attempt` | Cron (`ingest`, always) | `/api/quakes`, `/api/status` | `{ at, ok, ok_sources, total, written, deleted, code?, sources }` | Overwritten in place |
| `scheduled_ingest_lease` | Cron (`withIngestLease`) | Cron | `"<expiry_unix>:<uuid>"` (20-min TTL, owner-matched `DELETE`) | Deleted in `finally` |
| `ai_brief_24h` | Cron (`maybeRefreshAiBrief`) | `/api/quakes`, `/api/brief` | `{ text, model, engine, generated_at, window_hours: 24, total, significant_id, fingerprint }` | Considered fresh `< 6h` |
| `ai_digest_7d` | Cron (v2.0) | `/api/brief` | `{ text, model, engine, generated_at, window_hours: 168, fingerprint }` | Max 1 refresh / `6h` |
| `ai_explains_v1` | Cron (v2.0) | `/api/explain` | Map `event_id -> { text, model, engine, generated_at, ts }` | Max `60` entries, pruned `> 30d` |
| `ai_budget_v1` | Cron (v2.0) | Cron, `/api/explain` (read-only), `/api/status` | `{ month: "YYYY-MM", calls, brief_calls, digest_calls, precompute_calls, est_neurons, est_usd, cap_usd: 3.5, updated_at }` | Resets on UTC month rollover |
| `live_enrich_v1` | Cron (v2.0) | Cron, `/api/quakes`, `/api/status` | Map `event_id -> { ts, mt, pager, emscFelt, attempts, checked_at }` | Pruned `> 30d`; max `3` enrich attempts/event, `> 30 min` retry spacing |

---

## 5. Workers AI Neuron & Cost Accounting Model

| Parameter | Value |
| --- | --- |
| Primary model | `@cf/aisingapore/gemma-sea-lion-v4-27b-it` (`31,876` in / `50,488` out Neurons per `1M` tokens) |
| Fallback model | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (`26,636` in / `204,818` out Neurons per `1M` tokens) |
| Free tier allowance | `10,000 Neurons/day` (`~300,000/mo` nominal; conservative `250,000 Neurons/mo` buffer used in billing formula) |
| Overage unit cost | `$0.011 / 1,000 Neurons` |
| Hard circuit-breaker | `AI_MONTHLY_CAP_USD = 3.50` (`70%` of `$5.00/mo`, safely below `80%` = `$4.00/mo`) |
| Token estimator | `Math.ceil(chars / 3.2)` (conservative for Indonesian text) |

Formula applied inside cron after each successful AI call:

```js
const estNeuronsCall =
  (inTokens / 1_000_000) * rate.inPer1M + (outTokens / 1_000_000) * rate.outPer1M;
const est_usd = Math.max(0, (est_neurons - 250_000) / 1000) * 0.011;
```

Baseline cost expectation (SEA-LION 27B, ~450 in / ~200 out tokens per call = `~24.4` Neurons/call):
- Even at ~100 cron calls/day (well above normal fingerprint-skipped cadence), monthly total is `~73,000 Neurons/mo`, far inside the free daily allowance -> **`$0.00/mo` overage**.
- If fallback or unexpected churn ever drives `est_usd >= 3.50`, cron skips all AI tasks and `GET /api/explain` bypasses `env.AI.run` with `budget_guarded: true` and deterministic Indonesian output.

Output sanitization (`sanitizeAiText`): strips `* _ \` > #` and leading list markers, collapses whitespace, requires length `35..750` chars, and rejects text matching `/\b(segera evakuasi|peringatan dini aktif|awas tsunami sekarang)\b/i`.

---

## 6. Upstream Enrichment & EMSC Stream Contract

- **Cron USGS detail enrichment**: up to `3` events/cycle within last `14` days (`mag >= 5.0`, or `bmkg_dirasakan` with `mag >= 4.5`), non-BMKG-only IDs (`!id.startsWith('bmg') && !id.startsWith('bmkg:')`), `timeout 8 s`. Reads `properties.alert` (`pager`) and `properties.products['moment-tensor'][0].properties` (or `focal-mechanism` fallback). Never reads `properties.tsunami`.
- **Cron EMSC optional felt enrichment**: `https://www.seismicportal.eu/fdsnws/event/1/query` (`timeout 6 s`, silent catch so EMSC downtime never degrades `health.state` or fails cron).
- **Client EMSC WebSocket push**: `wss://www.seismicportal.eu/standing_order/websocket`, bbox-filtered, deduplicated against `state.liveEvents` (`120 s / 95 km` or matching ID), pauses when tab hidden, backoff `5 s -> 60 s`.

---

## 7. Catalog Export Schemas (`export-catalog.js`)

### 7.1 CSV (RFC 4180)

Header (exact column order):

```text
event_id,origin_time_utc,lat,lon,depth_km,mag,mag_type,source,region,regime_est,felt_bmkg,max_mmi,mt_strike1,mt_dip1,mt_rake1
```

- Strings containing `,`, `"`, `\n`, or `\r` are wrapped in `"` with embedded `"` escaped as `""`.
- `origin_time_utc`: `YYYY-MM-DDTHH:MM:SSZ` (auto-normalizes Unix seconds or milliseconds).
- Missing optional values serialize as empty string `""`.
- Supports both API short keys (`depth`, `src`, `place`, `regime`, `felt`, `mmi`) and canonical keys (`depth_km`, `source`, `region`, `regime_est`, `felt_bmkg`, `max_mmi`).

### 7.2 GeoJSON (RFC 7946)

`FeatureCollection` where each `Feature` has:
- `geometry`: `{ "type": "Point", "coordinates": [lon, lat, depth_km] }` (3D coordinate order: longitude, latitude, depth in km).
- `properties`: `{ event_id, origin_time_utc, mag, mag_type, depth_km, source, region, regime_est, felt_bmkg, max_mmi, pager, mt }`.

---

## 8. Data Attribution & Licensing

| Source | Role | Attribution / License |
| --- | --- | --- |
| BMKG InaTEWS | Official warnings, `live30event.xml`, `gempaQL.json`, `autogempa.json`, `gempadirasakan.json`, `gempaterkini.json` | Badan Meteorologi, Klimatologi, dan Geofisika (`https://inatews.bmkg.go.id/`) |
| USGS ComCat | Fused global catalog, moment-tensor products, PAGER impact scale | U.S. Geological Survey Earthquake Hazards Program (Public Domain) |
| EMSC / SeismicPortal | Real-time WSS push, optional crowdsourced felt counts | European-Mediterranean Seismological Centre (`https://www.seismicportal.eu/`) |
| GEM GAF-DB | Active fault traces (`gem-faults-id.geojson`) | Global Earthquake Model Foundation Global Active Faults Database (`CC-BY-SA 4.0`) |
| PB2002 | Tectonic plate boundaries (`pb2002-id.geojson`) | Bird (2003) / fraxen tectonicplates (`ODC-By`) |
| Slab2.0 | Subduction slab depth contours on `/penampang/` | USGS Slab2.0 (Hayes et al., 2018) |
| GEBCO | Bathymetry/topography profile on `/penampang/` | General Bathymetric Chart of the Oceans |
| Typography | `Newsreader`, `Schibsted Grotesk`, `IBM Plex Mono` | SIL Open Font License (OFL), self-hosted under `/fonts/` |

---

## 9. Future Phase 4B — DYFI-Lite Write-Path Security Contract (Deferred)

**Status:** Intentionally deferred and **not enabled** in v2.0. Do not implement a public `POST` endpoint until a Cloudflare Turnstile sitekey and secret are provisioned and approved.

When eventually enabled, the DYFI-Lite ("Did You Feel It — Lite") citizen felt-report path must obey all of the following:

1. **Isolation from read routes**: keep `POST /api/dyfi` strictly separate from public `GET`/`HEAD` routes so existing read-only zero-write invariants remain untouched.
2. **Bot protection**: require server-side Cloudflare Turnstile token verification (`siteverify`) before any D1 write.
3. **Privacy grid (`0.1°`)**: quantize submitted coordinates to a `0.1°` (~11 km) spatial cell before persistence; raw GPS coordinates, IP addresses, and device identifiers must never be stored in D1.
4. **Quorum suppression (`n >= 3`)**: never surface a grid cell publicly until at least `3` independent reports confirm shaking within the same event/time window.
5. **Input validation & rate limits**: validate `event_id` regex, MMI integer `1..10`, strict payload size cap, and per-cell / global Turnstile-verified rate limits.
6. **Epistemic separation**: display aggregated DYFI-Lite cells strictly as unverified community perception, visually separate from official BMKG `Dirasakan` reports and never overriding BMKG InaTEWS.
7. **Non-breaking storage & retention**: add an independent additive D1 table/retention job (30-day TTL) without modifying existing `quakes` or `meta` contracts.
