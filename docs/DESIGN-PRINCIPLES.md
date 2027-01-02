# quake.transbulent.id — Design Principles

Status: Active architectural standard (v2.0)  
Scope: `src`, `worker`, `docs`  
Companion docs: [GOAL.md](GOAL.md), [CONTRACT.md](CONTRACT.md), [SECURITY.md](../SECURITY.md)

Every interface, visualization, data pipeline, and Worker endpoint shipped on `quake.transbulent.id` must conform to four non-negotiable pillars.

---

## 1. Editorial Cartography & Muara Broadsheet Discipline

`quake.transbulent.id` follows Muara Riset's broadsheet editorial grammar: restrained typography, crisp hairline rules, sharp corners, high-contrast cartographic hierarchy, and zero ornamental clutter.

### 1.1 Dual-Theme Token Parity

Both themes are first-class citizens defined in `src/styles/editorial.css` and switched via `src/scripts/theme.js` (`STORAGE_KEY = 'tb_quake_theme'`, default `'dark'`). Every custom component, map layer, popup, legend, and SVG chart must derive colors from CSS custom properties or synchronized JS palettes (`GELAP` / `TERANG`).

| Role | Obsidian Gallery (`data-theme="dark"`) | Warm Newsprint (`:root`, light) |
| --- | --- | --- |
| Page background (`--bg`) | `#141413` | `#fff8f4` |
| Band background (`--bg-band`) | `#1c1c1a` | `#fff0ea` |
| Elevated surface (`--surface`) | `#1e1e1c` | `#ffffff` |
| Subtle surface (`--surface-subtle`) | `#252522` | `#faf3ee` |
| Primary ink (`--ink`) | `#f3eee6` | `#121212` |
| Muted ink (`--ink-muted`) | `#b5afa5` | `#55524e` |
| Hairline rule (`--rule`) | `#383632` | `#d6cdc5` |
| Strong rule (`--rule-strong`) | `#e8e1d6` | `#121212` |
| Primary accent (`--accent`) | `#5adbb5` | `#0b4a3e` |
| Accent soft fill (`--accent-soft`) | `#1a2d28` | `#e6f0ed` |
| Accent ink (`--accent-ink`) | `#071d18` | `#fff8f4` |
| Ochre highlight (`--ochre` / `--ochre-ink`) | `#2e2611` / `#f4d06f` | `#f4d06f` / `#121212` |
| Indigo / Crimson / Sage | `#9ea4f7` / `#ff7f8f` / `#243834` | `#363b8f` / `#b81d33` / `#cee0dc` |

Seismic regime semantic colors are tuned separately per theme to preserve WCAG AA legibility:

| Token | Meaning | Dark | Light |
| --- | --- | --- | --- |
| `--crustal` | Shallow crustal (<= 60 km) | `#ff5c6c` | `#c81e32` |
| `--mega` | Megathrust / interplate | `#ffb020` | `#b45309` |
| `--felt` | BMKG felt report highlight | `#fb923c` | `#c2410c` |
| `--slab` | Intermediate slab (60–300 km) | `#5cc8ff` | `#0369a1` |
| `--slab-deep` | Deep Wadati–Benioff (> 300 km) | `#9ea4f7` | `#4338ca` |
| `--user` | Local user marker / fitted reference | `#34d399` | `#047857` |
| `--warn` | Caution / stale / empirical note | `#f4d06f` | `#7d4a00` |
| `--ok` | Healthy / live status | `#5adbb5` | `#0b5d3f` |

### 1.2 Typography & Geometry

- **Self-hosted OFL fonts only** (`/fonts/*.woff2`, `font-display: swap`, `font-src 'self'`):
  - `Newsreader` (300–600) — editorial headlines and masthead titles (`--serif`).
  - `Schibsted Grotesk` (400–800) — UI chrome, controls, body prose (`--sans`).
  - `IBM Plex Mono` (400, 500) — timestamps, magnitudes, depths, coordinates, b-values, and table readouts (`--mono`, `font-variant-numeric: tabular-nums`).
- **Top Exhibition Bar** (`.top-index-bar`): `48px` desktop (`44px` on `<= 640px`), zero border-radius, `1px solid var(--rule)` bottom border.
- **Sharp broadsheet geometry**: panels, buttons, popups, inputs, and keycaps use `border-radius: 0` and hairline borders instead of blurred drop shadows or pill bloat.
- **Safe-zone discipline**: keep map attribution, mobile panel footers, toasts, and simulation HUDs clear of floating corner overlays and clear of `#region-bar` during map fly-ins.

### 1.3 Anti-Slop & Zero-Bloat Craft

- **Zero inline `style=""` attributes** in `index.astro` and `penampang.astro`. Enforced by `scripts/check-ui-hygiene.mjs`.
- **Zero emoji or dingbat slop** anywhere in `src/**` (regex: `[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]`). Use crisp inline `<svg>` icons (`14px x 14px`) where iconography is genuinely needed.
- **Zero redundant secondary labels**: every label earns its pixels. Do not repeat units, status words, or headings already conveyed by adjacent hierarchy.
- **Zero heavy charting libraries**: all analytical plots (Gutenberg-Richter FMD, Omori-Utsu aftershock decay, cross-sections, and focal-mechanism beachballs) are rendered directly with native SVG DOM or HTML5 Canvas.
- **Terminology hygiene**: never use the deprecated Indonesian phrasing for micro-watershed zones or signal tapping banned by `check-ui-hygiene.mjs`. When referencing geomorphological micro-watershed zonation, use `zona sisa`, `zona erosi`, and `zona deposisi`.

---

## 2. Scientific & Public-Safety Epistemic Honesty (P0)

Visual polish must never overstate scientific certainty or blur the line between informational analysis and official civil-protection warnings.

### 2.1 Official Warning Authority

- **BMKG InaTEWS is the sole official warning authority** (`https://inatews.bmkg.go.id/`). The direct InaTEWS link remains visible on both `/` and `/penampang/`, including on `390 x 844` mobile screens without requiring the user to expand a panel.
- **Never publish USGS `tsunami` flags** or legacy D1 `tsunami` column values in API responses or UI badges.
- BMKG `potensi` catalog text may appear only inside live event detail panels with explicit framing: **"bukan peringatan aktif"**.
- **USGS PAGER** (`green` / `yellow` / `orange` / `red`) is labeled strictly as an informational USGS impact scale, never as an official Indonesian warning or tsunami alert.
- **Workers AI outputs** (24h brief, 7d digest, event explainer) summarize only supplied numeric/catalog facts in neutral Indonesian, never predict aftershocks or major earthquakes, and pass output sanitization that rejects imperative evacuation/warning phrases (`segera evakuasi`, `peringatan dini aktif`, `awas tsunami sekarang`).

### 2.2 Honest Labeling of Models & Proxies

- **P/S-wave propagation simulator**: strictly framed as an educational homogeneous-medium model (`VP = 6.0 km/s`, `VS = 3.5 km/s`) — never marketed or visually styled as active Earthquake Early Warning (EEW).
- **GMPE + Worden et al. (2012) GMICE**: always labeled as a rough empirical estimate (`"Estimasi empiris kasar (Worden 2012) — bukan laporan resmi BMKG"`). When official BMKG `Dirasakan` data exists, BMKG reports always render first.
- **Tectonic zones & active faults** (`tectonics.js`, GEM GAF-DB, PB2002): presented strictly as spatial proximity estimates, never as proven causal attribution of an individual earthquake to a named fault segment.
- **Citizen reports**: BMKG `Dirasakan` count includes only official BMKG felt reports. EMSC crowdsourced felt counts (`emscFelt`) are separated and labeled as unverified citizen reports (`"Laporan warga EMSC (tidak terverifikasi)"`).

### 2.3 Statistical Validity Floors

- **Gutenberg-Richter (Aki-Utsu MLE, Shi & Bolt uncertainty)**: enforce a strict floor of **`N >= 30` events at `M >= Mc`** before publishing `b ± σb` and `a`. Below threshold, render a neutral insufficient-sample state rather than noisy parameters.
- **Omori-Utsu (continuous-time Poisson MLE)**: enforce a strict floor of **`N >= 25` aftershocks** following the mainshock before fitting `(K, c, p)`. Below threshold, suppress curve fitting and explain why. Aftershocks are events within twice the rupture length of the largest event (at least `50 km`), at `M >= Mc`, for at most `30` days or until an event of equal or larger size opens a new sequence (`aftershocks.js`).

### 2.4 Failure Honesty

- Distinguish **loading**, **ready**, **partial**, **stale**, **valid empty**, and **unavailable** states using the API `health` contract.
- Never render a timeout, fetch error, or cold start as `0` earthquakes.
- Separate system check time (`checked_at`) from the last usable snapshot time (`last_good_at`) and from the latest earthquake origin time.

---

## 3. Edge-First Zero-Waste Resilience

- **Strict read/write separation**: public `GET` and `HEAD` requests never write to D1, never claim leases, and never trigger upstream ingest. Only the scheduled cron (`*/5 * * * *`) ingests upstream feeds, guarded by a 20-minute ownership-tokenized D1 lease (`meta.scheduled_ingest_lease`).
- **Single opening request**: loading `/` issues exactly one opening data request (`GET /api/quakes?hours=24`, containing the 24h brief). Loading `/penampang/` issues zero API requests until the user opts into `#live30`. Clicking the `7 h` digest tab fetches `/api/brief` once and caches it in memory.
- **No stale browser contract masking**: live client fetches use `cache: 'no-store'` so pre-release browser HTTP caches cannot overwrite updated JSON contracts, while Cloudflare's edge Cache API continues shielding D1.
- **Graceful degradation**:
  - **WebGL / Tiles**: if WebGL fails, loses context, or the map is not ready within 15 seconds, users still get the searchable event list, detail dialog, and official source links without a canvas.
  - **WebSocket (`emsc-stream.js`)**: if EMSC WSS is blocked, offline, or the tab is hidden, the stream pauses/backs off silently (`5s -> 60s`) with zero unhandled errors and no impact on D1-backed data.
  - **Upstream partial outages**: EMSC enrichment and single-feed failures never fail cron or flip healthy catalogs to `unavailable`.
- **Motion accessibility**: `prefers-reduced-motion` is honored globally — disabling pulsing DOM ripple markers, collapsing P/S-wave simulation to static `t = 30s` isochrone rings without a `requestAnimationFrame` loop, and suppressing CSS transitions/nudges.
- **Privacy by design**: user geolocation is never requested automatically, stays 100% local inside the browser for distance/GMICE/S-P calculations, and is never transmitted to the Worker or D1 (`Permissions-Policy: geolocation=(self), camera=(), microphone=()`).

---

## 4. Cost Discipline

`quake.transbulent.id` operates as a lean Cloudflare Workers + D1 + Workers AI utility with predictable near-zero marginal cost.

- **Workers AI hard circuit-breaker**: `$3.50/month` (70% of a `$5.00/month` ceiling, staying safely below 80% = `$4.00/month`).
- **Normal baseline**: `$0.00/month` overage inside Cloudflare's `10,000 free Neurons/day` allowance (tracked conservatively against a `250,000 Neurons/month` free buffer).
- **Cost controls by architecture**:
  - Monthly Neuron & USD accounting (`meta.ai_budget_v1`) updates inside cron only.
  - 24h brief skips AI invocation when event fingerprint is unchanged within the cache window.
  - 7d digest runs at most once every 6 hours and only when stats change.
  - Significant event explainers are precomputed in cron (max 2 per cycle, cached in `meta.ai_explains_v1` up to 60 entries) so public reads hit Cache API or D1 metadata with zero AI calls.
  - Per-actor (`5 / 10 min`) and global (`20 / 10 min`) rate limits bound cache-miss explainer traffic.
  - When `est_usd >= 3.50`, both cron and `/api/explain` fall back cleanly to deterministic Indonesian templates at `$0.00` cost.
- **D1 write discipline**: diff-only upserts (`needsUpsert`), batched inserts (`5 rows x 15 cols = 75 params`, safely under D1's 100-parameter ceiling), and 30-day catalog retention keep D1 storage and row writes flat.
