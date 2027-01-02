# Sentinel Seismik · Indonesia Earthquake Observatory (`quake-id` v2.0)

**Real-time Indonesian Web-GIS earthquake observatory fusing BMKG InaTEWS, USGS ComCat, and optional client-side EMSC WebSocket push — featuring active-fault overlays (GEM GAF-DB & PB2002), live focal-mechanism beachballs, Gutenberg-Richter & Omori-Utsu analysis, an educational P/S-wave simulator, regime-aware GMICE estimates, and a Slab2.0 hypocenter cross-section.**

[![Live Map](https://img.shields.io/badge/Live_Map-quake.transbulent.id-5adbb5?style=flat-square&logo=cloudflare&logoColor=141413)](https://quake.transbulent.id/)
[![Data Fusion](https://img.shields.io/badge/Data-BMKG_InaTEWS_+_USGS_+_EMSC-ffb020?style=flat-square)](https://inatews.bmkg.go.id/)
[![Stack](https://img.shields.io/badge/Stack-Astro_5_+_MapLibre_GL_v5-1e1e1c?style=flat-square)](https://maplibre.org/)
[![Edge](https://img.shields.io/badge/Edge-Cloudflare_Workers_+_D1-f38020?style=flat-square&logo=cloudflareworkers&logoColor=white)](https://workers.cloudflare.com/)
[![CI](https://github.com/gisrad/quake-id/actions/workflows/ci.yml/badge.svg)](https://github.com/gisrad/quake-id/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0b4a3e?style=flat-square)](LICENSE)

![Sentinel Seismik v2.0 Obsidian dark view over Indonesia showing fused BMKG and USGS seismicity, GEM active faults, PB2002 plate boundaries, and Workers AI 24h brief](docs/preview-desktop.png)

---

## Public-Safety Notice & Scope

- Official earthquake and tsunami warnings in Indonesia belong **solely to BMKG InaTEWS** (<https://inatews.bmkg.go.id/>).
- This application **never publishes USGS `tsunami` flags** and contains no tsunami warning badge or alert prioritization. BMKG `potensi` text appears only inside live event details, labeled as a catalogue note (**not an active warning**).
- Tectonic-zone labels and nearby fault names are spatial proximity estimates, not causal attribution.
- The P/S-wave simulator is an **educational homogeneous-medium visualization** (not Earthquake Early Warning).
- Empirical local shake estimates (GMPE + Worden et al., 2012 GMICE) defer to official BMKG `Dirasakan` reports whenever available.

---

## Previews

| Warm Newsprint · Palu 2018 Replay & GR/Omori Lab | `/penampang/` · Slab2.0 + Live 30-Day Overlay |
| :---: | :---: |
| ![Warm Newsprint Replay Palu 2018 with Gutenberg-Richter and Omori-Utsu native SVG curves](docs/preview-newsprint.png) | ![Hypocenter cross-section over Java showing Slab2.0 surface, beachballs, and live 30-day diamond overlay](docs/preview-penampang.png) |

<details>
<summary>Mobile responsive preview (390x844 viewport with visible BMKG InaTEWS link)</summary>

<p align="center">
  <img src="docs/preview-mobile.png" alt="Sentinel Seismik mobile layout over Indonesia" width="320" />
</p>

</details>

---

## What's New in v2.0

| Capability | Details |
| :--- | :--- |
| **Dual-Theme Broadsheet UI** | **Obsidian Gallery** (default dark) and **Warm Newsprint** (light) themes with self-hosted OFL fonts (`Newsreader`, `Schibsted Grotesk`, `IBM Plex Mono`), zero inline `style=""` in `.astro`, and zero heavy charting libraries. |
| **GEM GAF-DB & PB2002 Layers** | `410` clipped active faults (`86.8 KB`, CC-BY-SA 4.0) + `45` plate boundaries (`11.3 KB`, ODC-By) = **`95.8 KB` total**, toggleable with kinematic fault popups (`slip_type`, `net_slip_rate`, `dip_dir`). |
| **Research-Ready Export** | Client-side RFC 4180 **CSV** and 3D RFC 7946 **GeoJSON** (`[lon, lat, depth_km]`) export synced to magnitude, depth-band, and map-viewport bbox filters. |
| **Live Focal Beachballs & PAGER** | Cron enriches eligible `M >= 5.0` (or felt `M >= 4.5`) events with USGS `moment-tensor`/`focal-mechanism` (`np1`, `np2`, `mrr..mtp`), informational PAGER alert level, and optional EMSC felt count. Rendered with the same equal-area projection used on `/penampang/` (`< 0.05 deg` verified against ObsPy). |
| **Quantitative Seismology Lab** | Native dual-theme SVG **Gutenberg-Richter FMD** (`Mc` MAXC, Aki-Utsu MLE `b ± σb`, floor `N >= 30`) and **Omori-Utsu** aftershock decay (continuous-time Poisson MLE `K, c, p`, floor `N >= 25`) on both `/` (Live & Palu/Lombok 2018 Replays) and `/penampang/` corridors. |
| **Educational P/S-Wave Simulator** | Geodesic P (`6.0 km/s`) and S (`3.5 km/s`) propagation rings on Live and Replay events with `prefers-reduced-motion` static isochrone fallback and theoretical `tP / tS / (S-P)` readout for optional local browser position. |
| **EMSC Real-Time WebSocket** | Direct browser-side `wss://www.seismicportal.eu/standing_order/websocket` listener (pauses when tab is hidden, exponential backoff `5s -> 60s`, deduplicated against `/api/quakes`). |
| **Budgeted Cloudflare Workers AI** | Optional cron-precomputed 24h brief, 7d tectonic digest (lazy `7 h` tab), and significant-event explainers (`gemma-sea-lion-v4-27b-it` with `llama-3.3-70b-instruct-fp8-fast` fallback), **hard-capped at `$3.50/mo`** (deterministic Indonesian fallback when omitted or capped; zero AI calls and zero D1 writes on `GET`). |
| **Hardened Edge Worker** | Read-only `GET`/`HEAD` API, 20-minute ownership-tokenized D1 ingest lease, scanner probe shield (`404` on `.env`, `wp-login.php`, etc.), `X-Frame-Options: DENY`, `COOP`/`CORP: same-origin`, strict `font-src 'self'`, and atomic `Cache-Control`. |

---

## Architecture & Governance Docs

- [docs/DESIGN-PRINCIPLES.md](docs/DESIGN-PRINCIPLES.md) — editorial tokens, epistemic honesty rules, resilience, and cost discipline.
- [docs/GOAL.md](docs/GOAL.md) — v2.0 measurable acceptance criteria across Waves 1–4.
- [docs/CONTRACT.md](docs/CONTRACT.md) — HTTP API schemas, D1 `meta` contract, CSP, caching matrix, Workers AI accounting, export schemas, and deferred Phase 4B DYFI-Lite contract.
- [SECURITY.md](SECURITY.md) — credential boundaries and vulnerability reporting.

---

## Local Development & Deployment

### Prerequisites

- Node.js `>= 22` (used by `node:sqlite` in `tests/worker.test.mjs` and CI)
- Cloudflare account with Wrangler (`npx wrangler`) for deploying the Worker + D1

### 1. Local Verification & Frontend Dev

```bash
npm ci
npm run check:security
npm run check:ui
npm run check:section
npm run check:seismo
npm test
npm run build
npm run dev
```

To rebuild the clipped GEM GAF-DB and PB2002 GeoJSON layers from upstream:

```bash
npm run build:tectonics
```

### 2. Deploy to Cloudflare Workers + D1

1. Copy the sanitized configuration template (never commit `wrangler.toml`):
   ```bash
   cp wrangler.toml.example wrangler.toml
   ```
2. Provision D1 and apply `worker/schema.sql`:
   ```bash
   npx wrangler d1 create quake-id
   # Paste the returned database_id into wrangler.toml
   npx wrangler d1 execute quake-id --remote --file=worker/schema.sql
   ```
3. *(Optional)* Uncomment `[ai] binding = "AI"` in `wrangler.toml` to enable Workers AI briefs, 7d digests, and precomputed explainers (capped at `$3.50/mo`; falls back cleanly to deterministic templates without it).
4. Build and deploy:
   ```bash
   npm run build
   npx wrangler deploy
   ```
5. Keep `[triggers] crons = ["*/5 * * * *"]`. Public data endpoints never write to D1 or call upstream feeds; verify after the first cron run via `GET /api/status` (`health.state = "ready"`).

---

## Repository Structure

```text
quake-id/
├── .github/workflows/ci.yml         # CI: security, UI hygiene, section, seismo, worker tests, build
├── astro.config.mjs                 # Astro 5 static configuration
├── wrangler.toml.example            # Sanitized Worker + D1 + optional AI template
├── worker/
│   ├── index.js                     # Read-only API, tile proxy, cron ingest, MT enrich, AI budget guard
│   ├── sentinel-ingest.js           # Ownership-tokenized D1 lease & health state helpers
│   └── schema.sql                   # D1 quakes & meta schema
├── src/
│   ├── pages/                       # index.astro, penampang.astro, 404.astro
│   ├── styles/editorial.css         # Obsidian Gallery & Warm Newsprint design tokens
│   ├── lib/                         # sentinel-live.js, sentinel-map.js, sentinel-status.css
│   └── scripts/
│       ├── quake.js                 # MapLibre controller, filters, exports, beachballs, HUDs
│       ├── tectonics.js             # Curated Indonesian structures & 3-regime classifier
│       ├── indonesia.js             # Regional bounds, provinces, WIB/WITA/WIT formatting
│       ├── theme.js                 # Dual-theme persistence
│       ├── export-catalog.js        # Pure ESM RFC 4180 CSV & 3D GeoJSON exporter
│       ├── aftershocks.js           # Aftershock selection: rupture-scaled radius, Mc, time window
│       ├── seismo-stats.js          # Gutenberg-Richter (Aki-Utsu) & Omori-Utsu (Poisson MLE) + SVG
│       ├── gmice.js                 # Regime-aware GMPE + Worden (2012) GMICE estimator
│       ├── wave-sim.js              # Educational P/S-wave geodesic ring simulator
│       ├── emsc-stream.js           # Client-side EMSC WebSocket stream
│       └── penampang/               # Slab2.0 cross-section geometry, beachballs, canvas, live30 overlay
├── scripts/
│   ├── build-tectonic-layers.mjs    # Clip & simplify GEM GAF-DB + PB2002 GeoJSON (< 450 KB)
│   ├── check-section.mjs            # GeographicLib & ObsPy reference verification
│   ├── check-seismo-stats.mjs       # GR, Omori, GMICE, export, and nodal round-trip checks
│   ├── check-ui-hygiene.mjs         # Fonts, zero inline styles, zero emojis, InaTEWS check
│   ├── security-check.mjs           # Automated pre-push secret/UUID/email/path scanner
│   ├── bake-replay.mjs              # Historical Palu/Lombok 2018 sequence builder
│   ├── bake-section-*               # Rebuild static section catalog & coastline
│   └── update-section-catalog.mjs   # Append newer USGS ComCat events to section catalog
├── tests/worker.test.mjs            # Worker P0, lease, MT enrichment, AI budget & security tests
├── public/
│   ├── data/                        # GEM faults, PB2002, basemap GeoJSON, replays, penampang/
│   └── fonts/                       # Self-hosted Newsreader, Schibsted Grotesk, IBM Plex Mono (OFL)
├── docs/                            # DESIGN-PRINCIPLES, GOAL, CONTRACT & preview PNGs
├── CITATION.cff                     # Machine-readable software citation metadata
├── THIRD_PARTY_NOTICES.md           # Upstream data, font & scientific references
├── SECURITY.md                      # Security boundaries & advisory reporting
└── LICENSE                          # MIT License
```

---

## Citation & License

Cite via GitHub's **"Cite this repository"** widget ([CITATION.cff](CITATION.cff)). Code is released under the [MIT License](LICENSE); upstream seismic catalogs, vector datasets, fonts, and tile attributions are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
