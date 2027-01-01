# quake.transbulent.id — North Star Goal & Acceptance Criteria

Status: v2.0 release specification  
Scope: Waves 1–4 (and explicitly deferred Phase 4B)  
Companion docs: [DESIGN-PRINCIPLES.md](DESIGN-PRINCIPLES.md), [CONTRACT.md](CONTRACT.md), [SECURITY.md](../SECURITY.md)

---

## North Star

Transform `quake.transbulent.id` from a live earthquake viewer into **Indonesia's real-time Web-GIS seismology and quantitative risk-analysis platform** — combining multi-source Indonesian/global catalogs, official active-fault geometry, live moment-tensor beachballs, classical statistical seismology, empirical shaking proxies, and budgeted AI synthesis — while preserving:

- **`< 2 s` initial load** on desktop and mid-tier mobile (single opening `/api/quakes` GET, async MapLibre loading, self-hosted fonts).
- **Zero-bloat stack**: `astro` + `maplibre-gl` + pure ESM modules + native SVG/Canvas (zero heavy charting frameworks).
- **Dual-theme editorial parity**: Obsidian Gallery (`dark`) and Warm Newsprint (`light`) across `/` and `/penampang/`.
- **Verified scientific rigor & P0 public-safety integrity**: BMKG InaTEWS remains the exclusive official warning authority; no USGS tsunami flags; no false EEW claims; no uncalibrated statistics.
- **Zero breaking D1 schema changes** and **`$0.00/month` normal Workers AI overage** (hard circuit-breaker at `$3.50/month`).

---

## Wave Architecture

| Wave | Focus | Key Modules / Artifacts |
| --- | --- | --- |
| Wave 1 — Cartographic & Data Foundation | Official GEM GAF-DB + PB2002 vector layers, RFC 4180 CSV & RFC 7946 GeoJSON export, architectural docs | `build-tectonic-layers.mjs`, `gem-faults-id.geojson`, `pb2002-id.geojson`, `export-catalog.js`, `docs/*.md` |
| Wave 2 — Quantitative Seismology Core | Aki-Utsu Gutenberg-Richter, Omori-Utsu Poisson MLE, regime-aware GMPE + Worden (2012) GMICE, P/S-wave simulator, EMSC WSS client | `seismo-stats.js`, `gmice.js`, `wave-sim.js`, `emsc-stream.js`, `check-seismo-stats.mjs` |
| Wave 3 — Edge Enrichment & Budgeted AI | Live USGS moment-tensor/PAGER + optional EMSC felt enrichment, precomputed explainers, 7d digest, `$3.50/mo` AI circuit-breaker, WSS CSP | `worker/index.js`, `wrangler.toml.example`, `tests/worker.test.mjs` |
| Wave 4 — Editorial UI Integration & QA | Live beachballs, GR/Omori lab, wave HUD, EMSC toast, GMICE readouts, `/penampang/` live 30d overlay & corridor GR, dual-theme & mobile QA | `index.astro`, `quake.js`, `editorial.css`, `penampang.astro`, `penampang/*.js` |
| Phase 4B (Deferred) | DYFI-Lite crowdsourced felt write-path with Turnstile, `0.1°` privacy grid, quorum `n >= 3` | Deferred until Turnstile sitekey is provisioned (see [CONTRACT.md](CONTRACT.md#9-future-phase-4b--dyfi-lite-write-path-security-contract-deferred)) |

---

## Measurable Acceptance Criteria by Pillar

### 1. Tectonic Web-GIS Layers (`gis-data`, `ui-home`)

- `public/data/gem-faults-id.geojson` is a valid GeoJSON `FeatureCollection` with **`> 50`** fault features clipped to Indonesia/SE Asia (`[90.0, -15.0, 145.0, 10.0]`, segment clip `[88, -17, 147, 12]`), simplified via Douglas-Peucker (`tol = 0.015°–0.02°`), rounded to 4 decimals (`~11 m`).
- `public/data/pb2002-id.geojson` is a valid GeoJSON `FeatureCollection` with **`> 10`** plate boundary features.
- **Combined raw size** of `gem-faults-id.geojson` + `pb2002-id.geojson` is strictly **`< 450 KB`**.
- Both layers render on `/` with independent toggles (`#toggle-gem-faults`, `#toggle-plates`), readable in both Obsidian and Newsprint themes, and clicking a GEM fault opens a broadsheet popup listing `name`, `slip_type`, `net_slip_rate`, `dip_dir`, and `GEM GAF-DB · CC-BY-SA`.
- Served with `Cache-Control: public, max-age=86400`.

### 2. Research-Ready Catalog Export (`gis-data`, `ui-home`)

- `toSeismoCsv(events)` produces valid RFC 4180 CSV accepted by Excel/pandas/QGIS with exact header:
  `event_id,origin_time_utc,lat,lon,depth_km,mag,mag_type,source,region,regime_est,felt_bmkg,max_mmi,mt_strike1,mt_dip1,mt_rake1`
- `toSeismoGeoJson(events)` produces valid RFC 7946 `FeatureCollection` with 3D Point coordinates `[lon, lat, depth_km]` accepted by QGIS/GDAL.
- Export buttons reflect currently filtered visible events (Live or Replay), normalize Unix seconds/ms timestamps to UTC ISO-8601, and display concise count confirmation without leaking errors.
- Pure ESM with zero DOM dependency in serialization functions so Node unit tests import them directly.

### 3. ObsPy-Grade Live Focal Mechanism Beachballs (`ui-penampang`, `worker-cf`, `ui-home`)

- `mekDariNodal(strike, dip, rake)` in `src/scripts/penampang/inti.js` agrees with existing `mekanisme()` nodal-plane decomposition round-trip to **`< 0.05°`** across `mekanisme.csv`.
- `klasifikasiMekanisme(rake)` maps thrust (`45°..135°` -> `Sesar Naik`), normal (`-135°..-45°` -> `Sesar Turun`), and strike-slip (else -> `Sesar Geser`).
- Existing `penampang` exports stay intact (`npm run check:section` prints `Semua cocok`).
- Worker cron enriches eligible USGS-backed events (`mag >= 5.0` or felt `mag >= 4.5`, last 14 days, max 3/cycle, max 3 attempts) into `meta.live_enrich_v1` with compact `mt`, `pager`, and optional `emscFelt` — **never** reading or exposing `properties.tsunami`.
- `/` event popup renders a `76 x 76 px` theme-aware canvas beachball (`gambarBola` with `GELAP` / `TERANG`) beside `NP1 / NP2` and fault classification whenever `ev.mt` is available.

### 4. Quantitative Seismology (`seismo-core`, `ui-home`, `ui-penampang`)

- **Gutenberg-Richter (Aki-Utsu MLE + Shi & Bolt uncertainty)**:
  - Synthetic fixture (`b_true = 1.0`, `Mc = 4.0`, `N = 1000`): recovered `b` in **`[0.88, 1.12]`** and `Mc` in **`[3.9, 4.1]`**.
  - Small-sample guard: `N = 10` (`< 30` above `Mc`) returns `valid: false` with Indonesian explanation and no numeric `b`.
- **Omori-Utsu Aftershock Decay (continuous-time Poisson MLE)**:
  - Small-sample guard: `< 25` aftershocks returns `valid: false`.
  - Real `replays-quake.json` fixtures (**Palu 2018** and **Lombok 2018**): both GR and Omori converge (`valid: true`, `p` in **`[0.6, 1.6]`**, `c > 0`, `K > 0`).
- Rendered via native dual-theme SVG (`renderGrSvg`, `renderOmoriSvg`) using `IBM Plex Mono` tabular numerals on both `/` (collapsible `.seismo-lab`, auto-open in Replay) and `/penampang/` (`.analitik-gr` live corridor FMD reacting to B–B′ drag, swath width, start year, `#live30`, and theme).

### 5. Regime-Aware GMPE & Worden (2012) GMICE (`seismo-core`, `ui-home`)

- `estimateLocalShake({ mag, depthKm, epiDistKm, regime })` implements distinct `crustal`, `megathrust`, and `intraslab` PGA attenuation curves paired with Worden et al. (2012) bilinear GMICE.
- Strictly monotonic decrease in estimated MMI as `epiDistKm` increases.
- Passes all three synthetic reference benchmarks:
  - `M7.5` crustal at `20 km` epicentral / `15 km` depth -> **MMI `7.0–9.5`**
  - `M6.5` megathrust at `120 km` epicentral / `30 km` depth -> **MMI `3.8–6.2`**
  - `M5.0` crustal at `350 km` epicentral / `15 km` depth -> **MMI `1.0–2.5`**
- Always displays official BMKG `Dirasakan` before empirical estimates, includes explicit disclaimer text, and uses local-only browser geolocation.

### 6. Real-Time EMSC Stream & P/S-Wave Educational Simulator (`seismo-core`, `ui-home`)

- `emsc-stream.js` connects to `wss://www.seismicportal.eu/standing_order/websocket`, permitted by CSP `connect-src`.
- Pauses when `document.visibilityState === 'hidden'`, reconnects with exponential backoff (`5s -> 60s`), deduplicates against `state.liveEvents` (`120 s / 95 km` or matching ID), and degrades silently when offline.
- Quiet editorial toast avoids both `#region-bar`.
- `wave-sim.js` simulates geodesic P (`6.0 km/s`, dashed) and S (`3.5 km/s`, solid) rings on Live and Replay events, reports theoretical `tP / tS / (S-P)` if user location is enabled, renders static `t = 30s` isochrones under `prefers-reduced-motion`, and carries explicit `"Simulasi edukatif homogen — bukan peringatan dini"` disclaimer.

### 7. Workers AI Optimization & Hard Cost Guard (`worker-cf`, `ui-home`)

- Hard circuit-breaker at **`$3.50/mo`** (`70%` of `$5.00/mo`, safely below `80%` = `$4.00/mo`).
- Baseline overage target: **`$0.00/mo`** inside `10,000 free Neurons/day`.
- Cron updates `meta.ai_budget_v1`, skips unchanged 24h briefs via fingerprint, runs 7d digest (`meta.ai_digest_7d`) at most every `6h`, and precomputes up to `2` explainers/cycle (`meta.ai_explains_v1`, max `60` entries, pruned `> 30d`).
- `GET /api/explain` serves cached/precomputed entries with **0 AI calls and 0 D1 writes**; when `est_usd >= 3.50`, returns grounded deterministic fallback with `budget_guarded: true` and **0 AI calls**.
- `GET /api/status` exposes `ai_budget` and `enriched_mt`.
- Opening `/` still fires **1** opening `/api/quakes` GET; `7 h` digest loads `/api/brief` lazily once.

### 8. Performance, Security, Hygiene & Release Gates (`verifier`)

All gates must pass from `the repository root` before production deploy:

1. `docs/{DESIGN-PRINCIPLES,GOAL,CONTRACT}.md` present and aligned with repo code.
2. `gem-faults-id.geojson` + `pb2002-id.geojson` valid GeoJSON, feature thresholds met, combined `< 450 KB`.
3. `npm test` — **ALL pass** (original 8 + v2.0 AI budget/circuit-breaker/enrichment/CSP tests).
4. `npm run check:section` — prints `Semua cocok`.
5. `node scripts/check-seismo-stats.mjs` — **ALL pass** (GR, Omori Palu/Lombok, GMICE, plus `export-catalog.js` and `mekDariNodal` round-trip).
6. `npm run check:ui` — prints `UI hygiene PASSED` (4 self-hosted fonts, zero inline `style=""` in `.astro`, zero emojis/dingbats, zero forbidden terms, InaTEWS link on both pages).
7. `npm run check:security` — prints `OK`.
8. `npm run build` — clean 3-page Astro build (`/`, `/penampang/`, `/404`), no bloated chart libraries.
9. `npx wrangler deploy --dry-run` — succeeds cleanly.
10. Dual-theme visual & functional QA (`Obsidian` dark and `Newsprint` light, desktop `1365 x 768` and mobile `390 x 844`): 1 opening `/api/quakes` GET, GEM/PB2002 toggles + popup, export buttons, Palu 2018 Replay GR + Omori SVGs, P/S wave HUD, popup contrast & zero `#region-bar` collision, `/penampang/` corridor GR + `#live30` toggle, zero JS `pageerror`.
11. Live production smoke: `200` on `/`, `/penampang/`, `/api/status` (`health.state: "ready"`, `ai_budget.cap_usd: 3.5`), `/api/quakes?hours=24` (`brief`, zero `tsunami` fields), `/api/brief`, and both GeoJSON files (`Cache-Control: public, max-age=86400`), CSP containing `wss://www.seismicportal.eu`, and `X-Frame-Options: DENY`.
12. Rollback trigger: HTTP `500`, or `health.state: "unavailable"` triggers immediate `npx wrangler rollback` to the recorded prior Worker version ID.
