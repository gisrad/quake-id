import { createLiveFeed, describeLive, showSentinelDetail } from '../lib/sentinel-live.js';
import { attachTileFailover, startSentinelMap } from '../lib/sentinel-map.js';
import { getTheme, initTheme, toggleTheme } from './theme.js';
import {
  REGIONS,
  MOBILE_INITIAL_BOUNDS,
  INDONESIA_MAX_BOUNDS,
  locateIndonesia,
  formatZoneTime,
  formatTimeAgo
} from './indonesia.js';
import { TECTONIC_GEOJSON, classifyQuake, nearestStructure, haversineKm } from './tectonics.js';
import { toSeismoCsv, toSeismoGeoJson, downloadBlob } from './export-catalog.js';
import { computeGutenbergRichter, computeOmoriUtsu, renderGrSvg, renderOmoriSvg } from './seismo-stats.js';
import { estimateLocalShake } from './gmice.js';
import { createWaveSimulator } from './wave-sim.js';
import { createEmscStream } from './emsc-stream.js';
import { mekanisme, mekDariNodal, klasifikasiMekanisme } from './penampang/inti.js';
import { gambarBola, GELAP, TERANG } from './penampang/gambar.js';

const MAP_THEMES = {
  dark: {
    oceanBg: '#141413',
    landFill: '#242320',
    landCoast: '#4b4842',
    provinceBorders: '#363430',
    baseTiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    baseTilesFallback: ['/api/tiles/dark/{z}/{x}/{y}.jpg'],
    baseLabels: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
    baseLabelsFallback: ['/api/tiles/dark_ref/{z}/{x}/{y}.png'],
    tileBaseOpacity: 0.95,
    tileLabelOpacity: 0.88,
    sky: {
      'sky-color': '#0e0e0d',
      'horizon-color': '#1f1e1b',
      'fog-color': '#141413',
      'sky-horizon-blend': 0.38,
      'horizon-fog-blend': 0.52,
      'fog-ground-blend': 0.65
    },
    hillshadeShadow: '#000000',
    hillshadeHighlight: '#4b4842',
    crustal: '#ff5c6c',
    mega: '#ffb020',
    felt: '#fb923c',
    slab: '#5cc8ff',
    slabDeep: '#9ea4f7',
    user: '#34d399',
    gemFault: '#c97b84',
    plateBound: '#8f8a82',
    quakeStroke: 'rgba(20, 20, 19, 0.92)',
    deepFill: 'rgba(20, 20, 19, 0.62)',
    feltStroke: '#f3eee6',
    tectGlowOpacity: 0.16,
    svgGrid: '#383632',
    svgLabel: '#b5afa5',
    svgSparkLow: '#55524e'
  },
  light: {
    oceanBg: '#e8eef2',
    landFill: '#faf3ee',
    landCoast: '#b0a69c',
    provinceBorders: '#d6cdc5',
    baseTiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
    baseTilesFallback: ['/api/tiles/light/{z}/{x}/{y}.jpg'],
    baseLabels: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
    baseLabelsFallback: ['/api/tiles/light_ref/{z}/{x}/{y}.png'],
    tileBaseOpacity: 0.94,
    tileLabelOpacity: 0.92,
    sky: {
      'sky-color': '#dce6ee',
      'horizon-color': '#f3ede6',
      'fog-color': '#e8eef2',
      'sky-horizon-blend': 0.38,
      'horizon-fog-blend': 0.52,
      'fog-ground-blend': 0.65
    },
    hillshadeShadow: '#8f877f',
    hillshadeHighlight: '#fff8f4',
    crustal: '#c81e32',
    mega: '#b45309',
    felt: '#c2410c',
    slab: '#0369a1',
    slabDeep: '#4338ca',
    user: '#047857',
    gemFault: '#8f3d47',
    plateBound: '#5f6368',
    quakeStroke: 'rgba(255, 255, 255, 0.92)',
    deepFill: 'rgba(255, 255, 255, 0.72)',
    feltStroke: '#121212',
    tectGlowOpacity: 0.14,
    svgGrid: '#d6cdc5',
    svgLabel: '#55524e',
    svgSparkLow: '#9c948b'
  }
};

const getActiveTheme = () => {
  const attr = document.documentElement.dataset.theme;
  return attr === 'light' || attr === 'dark' ? attr : getTheme();
};
const getPalette = (theme = getActiveTheme()) => MAP_THEMES[theme] || MAP_THEMES.dark;

const initialTheme = initTheme();
const initialPalette = getPalette(initialTheme);

const STYLE = {
  version: 8,
  sources: {
    'basemap-land': {
      type: 'geojson',
      data: '/data/basemap-land.geojson'
    },
    'basemap-provinces': {
      type: 'geojson',
      data: '/data/basemap-provinces.geojson'
    },
    'base-tiles': {
      type: 'raster',
      tiles: initialPalette.baseTiles,
      tileSize: 256,
      maxzoom: 16,
      attribution: '© Esri, HERE, Garmin, © OpenStreetMap contributors'
    },
    'base-labels': {
      type: 'raster',
      tiles: initialPalette.baseLabels,
      tileSize: 256,
      maxzoom: 16
    }
  },
  layers: [
    {
      id: 'ocean-bg',
      type: 'background',
      paint: { 'background-color': initialPalette.oceanBg }
    },
    {
      id: 'land-fill',
      type: 'fill',
      source: 'basemap-land',
      paint: { 'fill-color': initialPalette.landFill }
    },
    {
      id: 'land-coast',
      type: 'line',
      source: 'basemap-land',
      paint: { 'line-color': initialPalette.landCoast, 'line-width': 0.9, 'line-opacity': 0.85 }
    },
    {
      id: 'province-borders',
      type: 'line',
      source: 'basemap-provinces',
      paint: { 'line-color': initialPalette.provinceBorders, 'line-width': 0.8, 'line-dasharray': [2, 2], 'line-opacity': 0.75 }
    },
    {
      id: 'base-tiles',
      type: 'raster',
      source: 'base-tiles',
      paint: { 'raster-opacity': initialPalette.tileBaseOpacity }
    },
    {
      id: 'base-labels',
      type: 'raster',
      source: 'base-labels',
      paint: { 'raster-opacity': initialPalette.tileLabelOpacity }
    }
  ]
};
const IMAGERY_FALLBACK = ['/api/tiles/esri/{z}/{x}/{y}.jpg'];
const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const REPLAY_URL = '/data/replays-quake.json';
const HOUR = 3600;

const $ = (id) => document.getElementById(id);
const fmtNum = new Intl.NumberFormat('id-ID');
const fmtUtc = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
});
const utcLabel = (ts) => `${fmtUtc.format(new Date(ts * 1000))} UTC`;
const formatDistKm = (km) =>
  km < 1 ? '<1 km' : km < 20 ? `${km.toFixed(1)} km` : `${fmtNum.format(Math.round(km))} km`;
const formatAccuracy = (m) =>
  !Number.isFinite(m) || m <= 0 ? '' : m >= 1000 ? `±${(m / 1000).toFixed(1)} km` : `±${Math.round(m)} m`;

const isMobile = () => window.matchMedia('(max-width: 640px)').matches;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const panelEl = $('panel');
const toggleBtn = $('panel-toggle');
const reopenBtn = $('panel-reopen');

function syncPanelChrome() {
  const open = panelEl.dataset.open === 'true';
  toggleBtn.setAttribute('aria-expanded', String(open));
  const foldSpan = toggleBtn.querySelector('.ico-fold');
  if (foldSpan) foldSpan.textContent = open ? '−' : '+';
  reopenBtn.hidden = isMobile() || open;
}

if (isMobile()) {
  panelEl.dataset.open = 'false';
}
syncPanelChrome();

function getMapPadding() {
  const open = panelEl.dataset.open === 'true';
  if (isMobile()) {
    const h = panelEl.offsetHeight || (open ? 370 : 120);
    const bottomInset = open ? Math.min(h + 12, window.innerHeight * 0.56) : h + 14;
    return { top: 100, right: 12, bottom: bottomInset, left: 12 };
  }
  const leftInset = open ? (panelEl.offsetWidth || 364) + 28 : 28;
  return { top: 108, right: 28, bottom: 28, left: leftInset };
}

let map;
let maplibregl;
let appliedTileTheme = initialTheme;
let baseTilesFailover = null;
let baseLabelsFailover = null;
let imageryFailover = null;

function rebindBaseTileFailovers(targetMap, palette) {
  baseTilesFailover?.cleanup();
  baseLabelsFailover?.cleanup();
  baseTilesFailover = attachTileFailover(targetMap, 'base-tiles', palette.baseTilesFallback);
  baseTilesFailover.arm();
  baseLabelsFailover = attachTileFailover(targetMap, 'base-labels', palette.baseLabelsFallback);
  baseLabelsFailover.arm();
}

function applyMapTheme(theme) {
  const resolved = theme === 'light' || theme === 'dark' ? theme : getActiveTheme();
  const p = getPalette(resolved);

  if (map) {
    if (map.getLayer('ocean-bg')) map.setPaintProperty('ocean-bg', 'background-color', p.oceanBg);
    if (map.getLayer('land-fill')) map.setPaintProperty('land-fill', 'fill-color', p.landFill);
    if (map.getLayer('land-coast')) map.setPaintProperty('land-coast', 'line-color', p.landCoast);
    if (map.getLayer('province-borders')) map.setPaintProperty('province-borders', 'line-color', p.provinceBorders);
    if (map.getLayer('base-tiles')) map.setPaintProperty('base-tiles', 'raster-opacity', p.tileBaseOpacity);
    if (map.getLayer('base-labels')) map.setPaintProperty('base-labels', 'raster-opacity', p.tileLabelOpacity);

    if (typeof map.setSky === 'function') {
      map.setSky(p.sky);
    }

    if (map.getLayer('hillshade')) {
      map.setPaintProperty('hillshade', 'hillshade-shadow-color', p.hillshadeShadow);
      map.setPaintProperty('hillshade', 'hillshade-highlight-color', p.hillshadeHighlight);
    }

    if (map.getLayer('pb2002-line')) {
      map.setPaintProperty('pb2002-line', 'line-color', p.plateBound);
    }
    if (map.getLayer('gem-faults-line')) {
      map.setPaintProperty('gem-faults-line', 'line-color', p.gemFault);
    }
    if (map.getLayer('tectonics-glow')) {
      map.setPaintProperty('tectonics-glow', 'line-color', [
        'match', ['get', 'kind'], 'megathrust', p.mega, 'thrust', p.felt, p.crustal
      ]);
      map.setPaintProperty('tectonics-glow', 'line-opacity', p.tectGlowOpacity);
    }
    if (map.getLayer('tectonics-line')) {
      map.setPaintProperty('tectonics-line', 'line-color', [
        'match', ['get', 'kind'], 'megathrust', p.mega, 'thrust', p.felt, p.crustal
      ]);
    }

    if (map.getLayer('user-acc-fill')) map.setPaintProperty('user-acc-fill', 'fill-color', p.user);
    if (map.getLayer('user-acc-line')) map.setPaintProperty('user-acc-line', 'line-color', p.user);

    if (map.getLayer('quakes-felt-ring')) {
      map.setPaintProperty('quakes-felt-ring', 'circle-stroke-color', p.feltStroke);
    }
    if (map.getLayer('quakes-deep-ring')) {
      map.setPaintProperty('quakes-deep-ring', 'circle-color', p.deepFill);
      map.setPaintProperty('quakes-deep-ring', 'circle-stroke-color', [
        'case', ['>', ['get', 'depth'], 300], p.slabDeep, p.slab
      ]);
    }
    if (map.getLayer('quakes-shallow-glow')) {
      map.setPaintProperty('quakes-shallow-glow', 'circle-color', [
        'case', ['==', ['get', 'regime'], 'crustal'], p.crustal, p.mega
      ]);
    }
    if (map.getLayer('quakes-shallow-core')) {
      map.setPaintProperty('quakes-shallow-core', 'circle-color', [
        'case', ['==', ['get', 'regime'], 'crustal'], p.crustal, p.mega
      ]);
      map.setPaintProperty('quakes-shallow-core', 'circle-stroke-color', p.quakeStroke);
    }

    if (appliedTileTheme !== resolved) {
      const baseSrc = map.getSource('base-tiles');
      if (baseSrc && typeof baseSrc.setTiles === 'function') {
        baseSrc.setTiles(p.baseTiles);
      }
      const labelSrc = map.getSource('base-labels');
      if (labelSrc && typeof labelSrc.setTiles === 'function') {
        labelSrc.setTiles(p.baseLabels);
      }
      rebindBaseTileFailovers(map, p);
      appliedTileTheme = resolved;
    }
  }

  renderDepthProfile(state.renderedEvents);
  renderSeismoLab();
  waveSim?.updateTheme();
  refreshPopupBeachballTheme();
  const sc = state.mode === 'replay' ? activeScenario() : null;
  if (sc) buildSparkline(sc);
}

const pulseMarkers = new Map();
const PULSE_LIMIT = 6;
const PULSE_AGE = 6 * HOUR;

function syncMapPulses() {
  if (!map) return;
  const active = new Set();
  if (state.mode === 'live' && !reducedMotion() && state.livePhase === 'ready') {
    const cutoff = Date.now() / 1000 - PULSE_AGE;
    const recent = state.renderedEvents
      .filter((ev) => ev.ts >= cutoff && state.showRegimes[ev.regime])
      .sort((a, b) => b.ts - a.ts)
      .slice(0, PULSE_LIMIT);
    for (const ev of recent) {
      active.add(ev.id);
      let marker = pulseMarkers.get(ev.id);
      if (!marker) {
        const el = document.createElement('div');
        el.className = 'seismic-pulse-marker';
        el.setAttribute('aria-hidden', 'true');
        el.style.setProperty('--pulse-delay', `${active.size * 170}ms`);
        marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([ev.lon, ev.lat]).addTo(map);
        pulseMarkers.set(ev.id, marker);
      } else {
        const point = marker.getLngLat();
        if (point.lng !== ev.lon || point.lat !== ev.lat) marker.setLngLat([ev.lon, ev.lat]);
      }
      marker.getElement().dataset.regime = ev.regime;
      marker.getElement().classList.toggle('very-deep', ev.depth > 300);
    }
  }
  for (const [id, marker] of pulseMarkers) {
    if (active.has(id)) continue;
    marker.remove();
    pulseMarkers.delete(id);
  }
}
let activePopup = null;
let activePopupEvent = null;
let pendingPopupMoveEnd = null;
let waveSim = null;
let emscStream = null;
let emscToastEvent = null;
let emscToastTimer = null;
let exportStatusTimer = null;
const emscSeenIds = new Set();
const explainCache = new Map();

const state = {
  mode: 'live',
  hours: 24,
  minMag: 0,
  depthBand: 'all',
  filterBbox: false,
  showFaults: true,
  showGemFaults: true,
  showPlates: true,
  emscEnabled: true,
  briefTab: '24h',
  digest7d: null,
  digest7dFetched: false,
  digest7dLoading: false,
  digest7dError: false,
  scenarioId: 'palu-2018',
  speed: 1,
  live: null,
  replays: null,
  t: 2880,
  playing: false,
  timer: null,
  lastListRender: 0,
  replayToken: 0,
  activeRegion: 'nusantara',
  activeListTab: 'shallow',
  showRegimes: { crustal: true, megathrust: true, intraslab: true },
  renderedEvents: [],
  userLoc: null
};

const wib = (ts) => formatZoneTime(ts, 'WIB');
const liveFeed = createLiveFeed({
  endpoint: '/api/quakes',
  recordsKey: 'events',
  onView(view) {
    const changed = state.live !== view.data || state.livePhase !== view.phase;
    state.live = view.data;
    state.livePhase = view.phase;
    const newest = view.data?.events[0];
    const note = $('live-note');
    note.classList.toggle('warn', ['partial', 'stale', 'unavailable'].includes(view.phase));
    note.textContent = describeLive(view, wib, newest
      ? `Gempa terakhir ${formatZoneTime(newest.ts, locateIndonesia(newest.lat, newest.lon).tz)}`
      : '');
    $('retry-live').hidden = view.phase !== 'unavailable';
    if (changed) render(true);
  }
});

const fc = (features) => ({ type: 'FeatureCollection', features });

function setRegionPressed(regionId) {
  state.activeRegion = regionId;
  for (const btn of document.querySelectorAll('[data-region]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.region === regionId));
  }
}

function focusRegion(regionId, animate = true) {
  const target = REGIONS.find((r) => r.id === regionId) || REGIONS[0];
  setRegionPressed(target.id);
  const useMobileTight = isMobile() && target.id === 'nusantara';
  const bounds = useMobileTight ? MOBILE_INITIAL_BOUNDS : target.bounds;
  map?.fitBounds(bounds, {
    padding: getMapPadding(),
    maxZoom: target.id === 'nusantara' ? 6 : 8.5,
    duration: animate && !reducedMotion() ? 700 : 0
  });
}

function flyToQuake(ev) {
  if (!map) {
    showQuakePopup(ev);
    return;
  }
  setRegionPressed('');
  if (isMobile() && panelEl.dataset.open === 'true') {
    panelEl.dataset.open = 'false';
    syncPanelChrome();
    toggleBtn.focus();
  }
  if (pendingPopupMoveEnd) {
    map.off('moveend', pendingPopupMoveEnd);
    pendingPopupMoveEnd = null;
  }
  const targetZoom = Math.max(map.getZoom(), ev.depth > 150 ? 6.5 : 8.2);
  map.flyTo({
    center: [ev.lon, ev.lat],
    zoom: targetZoom,
    padding: getMapPadding(),
    duration: reducedMotion() ? 0 : 750
  });
  const ensurePopupInView = showQuakePopup(ev);
  if (typeof ensurePopupInView === 'function') {
    pendingPopupMoveEnd = () => {
      pendingPopupMoveEnd = null;
      ensurePopupInView();
    };
    map.once('moveend', pendingPopupMoveEnd);
  }
}

// ---------- mekanisme fokal, PAGER, ekspor, AI brief & lab seismologi ----------
function resolveFocalMechanism(mt) {
  if (!mt || typeof mt !== 'object') return null;
  const hasTensor = ['mrr', 'mtt', 'mpp', 'mrt', 'mrp', 'mtp'].every((k) => Number.isFinite(Number(mt[k])) && mt[k] !== null && mt[k] !== '');
  if (hasTensor) {
    return mekanisme({
      mrr: Number(mt.mrr),
      mtt: Number(mt.mtt),
      mpp: Number(mt.mpp),
      mrt: Number(mt.mrt),
      mrp: Number(mt.mrp),
      mtp: Number(mt.mtp)
    });
  }
  const np1 = mt.np1;
  if (
    np1 &&
    Number.isFinite(Number(np1.strike)) &&
    Number.isFinite(Number(np1.dip)) &&
    Number.isFinite(Number(np1.rake))
  ) {
    return mekDariNodal(Number(np1.strike), Number(np1.dip), Number(np1.rake));
  }
  return null;
}

function getBeachballFill(ev) {
  const p = getPalette();
  if (ev?.regime === 'intraslab') return ev.depth > 300 ? p.slabDeep : p.slab;
  if (ev?.regime === 'megathrust') return p.mega;
  return p.crustal;
}

function buildBeachballCanvas(ev, mek) {
  const tema = getActiveTheme() === 'light' ? TERANG : GELAP;
  return gambarBola(mek, {
    ukuran: 152,
    isi: getBeachballFill(ev),
    azGaris: null,
    tema,
    sumbu: true
  });
}

function refreshPopupBeachballTheme() {
  if (!activePopup || !activePopupEvent?.mt) return;
  const popEl = activePopup.getElement?.();
  const holder = popEl?.querySelector('.pop-mt');
  const oldCanvas = holder?.querySelector('canvas');
  if (!holder || !oldCanvas) return;
  const mek = resolveFocalMechanism(activePopupEvent.mt);
  if (!mek) return;
  const nextCanvas = buildBeachballCanvas(activePopupEvent, mek);
  oldCanvas.replaceWith(nextCanvas);
}

const PAGER_LABELS = {
  green: 'Hijau',
  yellow: 'Kuning',
  orange: 'Jingga',
  red: 'Merah'
};

function getExportableEvents() {
  return state.renderedEvents.filter((e) => state.showRegimes[e.regime]);
}

function flashExportStatus(message) {
  const el = $('export-status');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  if (exportStatusTimer) clearTimeout(exportStatusTimer);
  exportStatusTimer = setTimeout(() => {
    el.hidden = true;
  }, 5000);
}

function exportCatalog(format) {
  const items = getExportableEvents();
  if (items.length === 0) {
    flashExportStatus('Tidak ada gempa pada filter aktif untuk diekspor.');
    return;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const tag = state.mode === 'replay' ? `replay-${state.scenarioId}` : `live-${state.hours}h`;
  if (format === 'csv') {
    const csv = toSeismoCsv(items);
    downloadBlob(`sentinel-seismik-${tag}-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    flashExportStatus(`${fmtNum.format(items.length)} gempa diekspor (CSV)`);
  } else {
    const geojson = JSON.stringify(toSeismoGeoJson(items), null, 2);
    downloadBlob(`sentinel-seismik-${tag}-${stamp}.geojson`, geojson, 'application/geo+json;charset=utf-8');
    flashExportStatus(`${fmtNum.format(items.length)} gempa diekspor (GeoJSON)`);
  }
}

function renderAiBrief() {
  const box = $('ai-brief');
  const label = $('ai-brief-label');
  const timeEl = $('ai-brief-time');
  const textEl = $('ai-brief-text');
  if (!box || !label || !timeEl || !textEl) return;

  for (const b of document.querySelectorAll('[data-brief-tab]')) {
    b.setAttribute('aria-pressed', String(b.dataset.briefTab === state.briefTab));
  }

  if (state.mode !== 'live') {
    box.hidden = true;
    return;
  }

  const brief24 = state.live?.brief;
  if (state.briefTab === '7d') {
    label.textContent = 'Ringkasan AI · 7 h';
    if (state.digest7dLoading) {
      timeEl.textContent = '';
      textEl.textContent = 'Memuat ringkasan tektonik 7 hari…';
      box.hidden = false;
      return;
    }
    if (state.digest7d?.text) {
      timeEl.textContent = state.digest7d.generated_at ? wib(state.digest7d.generated_at) : '';
      textEl.textContent = state.digest7d.text;
      box.hidden = false;
      return;
    }
    timeEl.textContent = '';
    textEl.textContent = state.digest7dError
      ? 'Ringkasan 7 hari gagal dimuat. Coba klik tab 7 h lagi.'
      : 'Ringkasan tektonik 7 hari belum tersedia saat ini.';
    box.hidden = !brief24?.text && !state.digest7dFetched;
    return;
  }

  label.textContent = 'Ringkasan AI · 24 j';
  if (brief24?.text) {
    textEl.textContent = brief24.text;
    timeEl.textContent = brief24.generated_at ? wib(brief24.generated_at) : '';
    box.hidden = false;
  } else {
    box.hidden = true;
  }
}

async function selectBriefTab(tab) {
  state.briefTab = tab;
  if (tab === '7d' && (!state.digest7dFetched || state.digest7dError) && !state.digest7dLoading) {
    state.digest7dLoading = true;
    state.digest7dError = false;
    renderAiBrief();
    try {
      const res = await fetch('/api/brief');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.digest7d = data?.digest_7d?.text ? data.digest_7d : null;
      state.digest7dFetched = true;
    } catch {
      state.digest7dError = true;
    } finally {
      state.digest7dLoading = false;
    }
  }
  renderAiBrief();
}

// Peluruhan susulan butuh gempa utamanya, sedangkan jendela replay (72-96 jam) membuangnya setelah
// beberapa hari. Jadi dalam replay dipakai seluruh arsip sampai saat ini, dengan saringan yang sama.
function omoriInput() {
  const sc = state.mode === 'replay' ? activeScenario() : null;
  if (!sc) return { events: getExportableEvents(), until: Number(state.live?.health?.last_good_at) || Date.now() / 1000 };
  const until = sc.t0 + state.t * 60;
  const mapBounds = state.filterBbox && map ? map.getBounds() : null;
  const events = sc.events
    .filter((raw) => raw.ts <= until && raw.mag >= state.minMag)
    .map(enrichEvent)
    .filter((ev) => state.showRegimes[ev.regime] && passesAreaFilters(ev, mapBounds));
  return { events, until };
}

function renderSeismoLab() {
  const grSvg = $('gr-svg');
  const omoriSvg = $('omori-svg');
  if (!grSvg || !omoriSvg) return;

  const events = getExportableEvents();
  const p = getPalette();

  const gr = computeGutenbergRichter(events.map((e) => e.mag));
  $('gr-n').textContent = fmtNum.format(gr.nTotal || 0);
  $('gr-mc').textContent = Number.isFinite(gr.mc) ? `M${gr.mc.toFixed(1)}` : '–';
  $('gr-b').textContent = gr.valid && Number.isFinite(gr.b)
    ? `${gr.b.toFixed(2)} ± ${Number.isFinite(gr.sigmaB) ? gr.sigmaB.toFixed(2) : '0.00'}`
    : '–';
  $('gr-a').textContent = gr.valid && Number.isFinite(gr.a) ? gr.a.toFixed(2) : '–';
  renderGrSvg(grSvg, gr, p);

  const decay = omoriInput();
  const omori = computeOmoriUtsu(decay.events, { until: decay.until });
  $('omori-n').textContent = fmtNum.format(omori.nAftershocks || 0);
  $('omori-k').textContent = omori.valid && Number.isFinite(omori.K) ? omori.K.toFixed(1) : '–';
  $('omori-cp').textContent = omori.valid && Number.isFinite(omori.c) && Number.isFinite(omori.p)
    ? `${omori.c.toFixed(2)} / ${omori.p.toFixed(2)}`
    : '–';
  $('omori-r2').textContent = omori.valid && Number.isFinite(omori.r2) ? omori.r2.toFixed(2) : '–';
  renderOmoriSvg(omoriSvg, omori, p);
}

// ---------- simulasi gelombang P & S (edukatif) ----------
function hideWaveHud() {
  const hud = $('wave-hud');
  if (hud) hud.hidden = true;
}

function updateWaveHud(info, ev) {
  const hud = $('wave-hud');
  if (!hud) return;
  hud.hidden = false;
  if (ev) {
    $('wave-hud-title').textContent = `M${ev.mag.toFixed(1)} · ${ev.loc?.province || ev.place}`;
  }
  const elapsed = Number.isFinite(info?.elapsedSec) ? info.elapsedSec : Number.isFinite(info?.t) ? info.t : 0;
  const rP = Number.isFinite(info?.radiusPKm) ? info.radiusPKm : Number.isFinite(info?.rPKm) ? info.rPKm : elapsed * 6.0;
  const rS = Number.isFinite(info?.radiusSKm) ? info.radiusSKm : Number.isFinite(info?.rSKm) ? info.rSKm : elapsed * 3.5;

  $('wave-hud-time').textContent = `t = ${Math.round(elapsed)} dtk${info?.staticMode ? ' (statis)' : ''}`;
  $('wave-hud-p').textContent = `R_P ${fmtNum.format(Math.round(rP))} km (6,0 km/dtk)`;
  $('wave-hud-s').textContent = `R_S ${fmtNum.format(Math.round(rS))} km (3,5 km/dtk)`;

  const userEl = $('wave-hud-user');
  const tP = info?.tP ?? info?.user?.tP;
  const tS = info?.tS ?? info?.user?.tS;
  const spLead = info?.spLead ?? info?.user?.spLead;
  if (Number.isFinite(tP) && Number.isFinite(tS)) {
    const sp = Number.isFinite(spLead) ? spLead : tS - tP;
    userEl.textContent = `Lokasi Anda: tP ${tP.toFixed(1)} dtk · tS ${tS.toFixed(1)} dtk · (S-P) ${sp.toFixed(1)} dtk`;
    userEl.hidden = false;
  } else {
    userEl.hidden = true;
  }
}

function stopWaveSim() {
  waveSim?.stop();
  hideWaveHud();
}

function startWaveSim(ev) {
  if (!map || !waveSim) return;
  if (activePopup) {
    activePopup.remove();
    activePopup = null;
    activePopupEvent = null;
  }
  updateWaveHud({ elapsedSec: 0, radiusPKm: 0, radiusSKm: 0 }, ev);
  waveSim.start(ev, state.userLoc);
}

// ---------- aliran EMSC WebSocket ----------
function hideEmscToast() {
  const toast = $('emsc-toast');
  if (toast) toast.hidden = true;
  emscToastEvent = null;
  if (emscToastTimer) {
    clearTimeout(emscToastTimer);
    emscToastTimer = null;
  }
}

function isDuplicateEvent(candidate, list) {
  if (!candidate || !Array.isArray(list)) return false;
  for (const existing of list) {
    if (existing.id && candidate.id && existing.id === candidate.id) return true;
    const dt = Math.abs((existing.ts || 0) - (candidate.ts || 0));
    if (dt <= 120) {
      const dist = haversineKm(existing.lat, existing.lon, candidate.lat, candidate.lon);
      if (dist <= 95) return true;
    }
  }
  return false;
}

function showEmscToast(ev) {
  const toast = $('emsc-toast');
  if (!toast) return;
  emscToastEvent = ev;
  const depthLabel = Number.isFinite(ev.depth) ? `${Math.round(ev.depth)} km` : '– km';
  $('emsc-toast-title').textContent = `M${ev.mag.toFixed(1)} · ${depthLabel} · ${ev.place || 'Wilayah Indonesia'}`;
  $('emsc-toast-sub').textContent = `${formatZoneTime(ev.ts, ev.loc.tz)} · klik untuk fokus`;
  toast.hidden = false;
  if (emscToastTimer) clearTimeout(emscToastTimer);
  emscToastTimer = setTimeout(hideEmscToast, 18000);
}

function handleEmscEvent(raw) {
  if (!raw || raw.action === 'delete' || state.mode !== 'live' || !state.emscEnabled) return;
  if (raw.id && emscSeenIds.has(raw.id)) return;
  if (isDuplicateEvent(raw, state.live?.events || [])) {
    if (raw.id) emscSeenIds.add(raw.id);
    return;
  }
  if (raw.id) emscSeenIds.add(raw.id);
  if (emscSeenIds.size > 200) {
    const first = emscSeenIds.values().next().value;
    emscSeenIds.delete(first);
  }
  const ev = enrichEvent({
    ...raw,
    depth: Number.isFinite(raw.depth) ? raw.depth : 10,
    place: raw.place || 'Wilayah Indonesia'
  });
  showEmscToast(ev);
}

function syncEmscStream() {
  const label = $('toggle-emsc')?.closest('label');
  if (!emscStream) {
    emscStream = createEmscStream({
      bbox: [94.0, -11.8, 141.2, 7.0],
      onEvent: handleEmscEvent,
      onStatus(status) {
        if (!label) return;
        const mapLabel = {
          live: 'Aliran EMSC aktif (real-time)',
          connecting: 'Menghubungkan ke EMSC…',
          paused: 'Aliran EMSC dijeda (tab tersembunyi)',
          offline: 'Aliran EMSC offline'
        };
        label.title = mapLabel[status] || 'Aliran EMSC';
      }
    });
  }
  if (state.mode === 'live' && state.emscEnabled) {
    emscStream.start();
  } else {
    emscStream.stop();
    hideEmscToast();
  }
}

// ---------- klasifikasi & profil kedalaman ----------
function enrichEvent(raw) {
  const c = classifyQuake(raw.lat, raw.lon, raw.depth, raw.mag);
  const loc = locateIndonesia(raw.lat, raw.lon);
  return {
    ...raw,
    regime: c.regime,
    regimeLabel: c.label,
    detail: c.detail,
    structureName: c.structureName,
    distKm: c.distKm,
    energyLabel: c.energyLabel,
    loc
  };
}

function currentRawEvents() {
  if (state.mode === 'live' && state.live) {
    return (state.live.events || []).map(enrichEvent);
  }
  if (state.mode === 'replay' && state.replays) {
    const sc = activeScenario();
    if (!sc) return [];
    const tEnd = sc.t0 + state.t * 60;
    const tStart = tEnd - sc.windowHours * 3600;
    const out = [];
    for (const raw of sc.events) {
      if (raw.ts >= tStart && raw.ts <= tEnd) out.push(enrichEvent(raw));
    }
    return out.sort((a, b) => b.ts - a.ts);
  }
  return [];
}

function activeScenario() {
  if (!state.replays) return null;
  return state.replays.scenarios.find((s) => s.id === state.scenarioId) || state.replays.scenarios[0];
}

function depthToY(depthKm) {
  // Skala kedalaman piecewise: 0-60 km (38 px), 60-300 km (30 px), 300-650 km (22 px)
  const d = Math.max(0, Math.min(650, depthKm || 0));
  if (d <= 60) return 4 + (d / 60) * 38;
  if (d <= 300) return 42 + ((d - 60) / 240) * 30;
  return 72 + ((d - 300) / 350) * 20;
}

function renderDepthProfile(events) {
  const svg = $('depth-profile');
  if (!svg) return;
  const ns = 'http://www.w3.org/2000/svg';
  const nodes = [];
  const p = getPalette();

  const sc = state.mode === 'replay' ? activeScenario() : null;
  const minLon = sc ? sc.bbox[0] : 94.0;
  const maxLon = sc ? sc.bbox[2] : 141.2;
  $('depth-axis').textContent = sc
    ? `${minLon.toFixed(1)}° – ${maxLon.toFixed(1)}°BT · 0–650 km`
    : '94°BT – 141°BT · 0–650 km';

  const makeEl = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };

  // Garis pemisah 60 km & 300 km
  for (const [km, label] of [[60, '60 km'], [300, '300 km']]) {
    const y = depthToY(km);
    nodes.push(makeEl('line', { x1: 0, y1: y, x2: 320, y2: y, stroke: p.svgGrid, 'stroke-dasharray': '3,3', 'stroke-width': 1 }));
    const txt = makeEl('text', {
      x: 316,
      y: y - 2,
      'text-anchor': 'end',
      fill: p.svgLabel,
      'font-size': 8.5,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace'
    });
    txt.textContent = label;
    nodes.push(txt);
  }

  // Prioritaskan event dirasakan/M>=4 dan event terbaru hingga max 360 node SVG agar tetap responsif di jendela 7h/30h
  const filtered = events.filter((ev) => state.showRegimes[ev.regime]);
  const capped =
    filtered.length <= 360
      ? filtered
      : [
          ...filtered.filter((e) => e.mmi >= 2 || e.felt || e.mag >= 4.0),
          ...filtered.filter((e) => !(e.mmi >= 2 || e.felt || e.mag >= 4.0))
        ].slice(0, 360);
  const ordered = [...capped].sort((a, b) => a.mag - b.mag);
  const fillMap = { crustal: p.crustal, megathrust: p.mega, intraslab: p.slab };

  for (const ev of ordered) {
    const x = Math.max(6, Math.min(312, 6 + ((ev.lon - minLon) / (maxLon - minLon)) * 282));
    const y = depthToY(ev.depth);
    const r = Math.max(2.2, Math.min(8.5, (ev.mag - 1.8) * 1.45));
    const isSlab = ev.regime === 'intraslab';
    const strokeCol = ev.depth > 300 ? p.slabDeep : fillMap[ev.regime];

    const c = makeEl('circle', {
      class: 'q-node',
      cx: x.toFixed(1),
      cy: y.toFixed(1),
      r: r.toFixed(1),
      fill: isSlab ? p.deepFill : strokeCol,
      'fill-opacity': isSlab ? 1 : 0.82,
      stroke: strokeCol,
      'stroke-width': isSlab ? 1.4 : ev.mmi >= 2 ? 1.2 : 0.45
    });
    const title = document.createElementNS(ns, 'title');
    title.textContent = `M${ev.mag.toFixed(1)} · ${ev.depth} km · ${ev.place}`;
    c.appendChild(title);
    c.addEventListener('click', () => flyToQuake(ev));
    nodes.push(c);
  }

  svg.replaceChildren(...nodes);
}

// ---------- render daftar & UI ----------
function showQuakePopup(ev) {
  if (activePopup) activePopup.remove();
  activePopupEvent = ev;

  const wrap = document.createElement('div');
  wrap.className = 'pop-wrap';

  // Focal mechanism beachball block (if ev.mt exists)
  const mek = resolveFocalMechanism(ev.mt);
  if (mek) {
    const mtBox = document.createElement('div');
    mtBox.className = 'pop-mt';
    mtBox.appendChild(buildBeachballCanvas(ev, mek));

    const meta = document.createElement('div');
    meta.className = 'pop-mt-meta';

    const primaryNp = ev.mt.np1 || mek.np1;
    const typeEl = document.createElement('span');
    typeEl.className = 'pop-mt-type';
    typeEl.textContent = klasifikasiMekanisme(primaryNp.rake);
    meta.appendChild(typeEl);

    const fmtNp = (np, label) =>
      `${label}: ${Math.round(np.strike)}°/${Math.round(np.dip)}°/${Math.round(np.rake)}°`;
    const np1El = document.createElement('span');
    np1El.textContent = fmtNp(mek.np1, 'NP1');
    const np2El = document.createElement('span');
    np2El.textContent = fmtNp(mek.np2, 'NP2');
    const srcEl = document.createElement('span');
    srcEl.className = 'pop-mt-src';
    srcEl.textContent = `Mekanisme fokal · ${ev.mt.src || 'USGS'}`;
    meta.append(np1El, np2El, srcEl);

    mtBox.appendChild(meta);
    wrap.appendChild(mtBox);
  }

  // PAGER impact pill (informational only, NOT tsunami warning)
  if (ev.pager && PAGER_LABELS[ev.pager]) {
    const pill = document.createElement('span');
    pill.className = 'pager-pill';
    pill.dataset.pager = ev.pager;
    pill.textContent = `PAGER: ${PAGER_LABELS[ev.pager]}`;
    const pNote = document.createElement('p');
    pNote.className = 'pager-note';
    pNote.textContent = 'Skala dampak USGS — bukan peringatan tsunami.';
    wrap.append(pill, pNote);
  }

  const el = document.createElement('dl');
  el.className = 'pop';

  const rows = [
    ['Magnitudo', `M ${ev.mag.toFixed(1)}${ev.magType ? ` (${ev.magType})` : ''}`],
    ['Zona perkiraan', ev.regimeLabel],
    ['Kedalaman', `${Number(ev.depth).toFixed(0)} km`],
    ['Lokasi', ev.place],
    ['Wilayah', ev.loc.province],
    ['Waktu', `${formatZoneTime(ev.ts, ev.loc.tz)} (${utcLabel(ev.ts)})`]
  ];
  if (ev.structureName) rows.push(['Struktur dekat (bukan penyebab)', `${ev.structureName} (~${ev.distKm} km)`]);
  // Always display BMKG Dirasakan FIRST before empirical estimates
  if (ev.felt) rows.push(['Dirasakan (BMKG)', ev.felt]);

  let hasShakeEstimate = false;
  if (state.userLoc) {
    const epiDistKm = haversineKm(state.userLoc.lat, state.userLoc.lon, ev.lat, ev.lon);
    const shake = estimateLocalShake({
      mag: ev.mag,
      depthKm: ev.depth,
      epiDistKm,
      regime: ev.regime
    });
    hasShakeEstimate = true;
    rows.push(['Jarak dari Anda', `${formatDistKm(epiDistKm)} (R ${formatDistKm(shake.hypDistKm)})`]);
    rows.push(['Estimasi lokal', `MMI ${shake.mmiRoman} (${shake.mmiBand}) · ${shake.labelId}`]);
  }

  if (ev.emscFelt > 0) {
    rows.push(['Laporan EMSC', `${fmtNum.format(ev.emscFelt)} laporan warga EMSC (tidak terverifikasi)`]);
  }
  if (state.mode === 'live' && ev.potensi) rows.push(['Keterangan katalog BMKG (bukan peringatan aktif)', ev.potensi]);
  rows.push(['Perkiraan energi radiasi', ev.energyLabel]);
  rows.push(['Katalog', ev.src]);

  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    el.append(dt, dd);
  }

  if (ev.url) {
    const dt = document.createElement('dt');
    dt.textContent = 'Detail USGS';
    const dd = document.createElement('dd');
    const a = document.createElement('a');
    a.href = ev.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${ev.id} ↗`;
    dd.appendChild(a);
    el.append(dt, dd);
  }

  wrap.appendChild(el);

  if (hasShakeEstimate) {
    const shakeNote = document.createElement('p');
    shakeNote.className = 'pop-shake-note';
    shakeNote.textContent = 'Estimasi empiris kasar (Worden 2012) — bukan laporan resmi BMKG.';
    wrap.appendChild(shakeNote);
  }

  const ensurePopupInView = () => {
    requestAnimationFrame(() => {
      const popEl = activePopup?.getElement?.();
      if (!popEl || !map) return;
      const r = popEl.getBoundingClientRect();
      const topSafe = isMobile() ? 98 : 112;
      if (r.top < topSafe) {
        map.panBy([0, r.top - topSafe - 8], { duration: reducedMotion() ? 0 : 200 });
      }
    });
  };

  const actions = document.createElement('div');
  actions.className = 'pop-actions';

  const waveBtn = document.createElement('button');
  waveBtn.type = 'button';
  waveBtn.className = 'pop-wave-btn';
  waveBtn.textContent = 'Simulasi gelombang P & S';
  waveBtn.disabled = !map;
  waveBtn.addEventListener('click', () => startWaveSim(ev));
  actions.appendChild(waveBtn);

  if (state.mode === 'live' && ev.id && ev.src !== 'EMSC-RT') {
    if (explainCache.has(ev.id)) {
      const out = document.createElement('p');
      out.className = 'pop-ai-out';
      out.textContent = explainCache.get(ev.id);
      actions.appendChild(out);
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-ai-btn';
      btn.textContent = 'Jelaskan gempa';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Memuat ringkasan…';
        try {
          const res = await fetch(`/api/explain?id=${encodeURIComponent(ev.id)}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          if (!data?.text) throw new Error('Empty explain');
          explainCache.set(ev.id, data.text);
          const out = document.createElement('p');
          out.className = 'pop-ai-out';
          out.textContent = data.text;
          btn.replaceWith(out);
          ensurePopupInView();
        } catch {
          btn.disabled = false;
          btn.textContent = 'Coba lagi';
        }
      });
      actions.appendChild(btn);
    }
  }

  wrap.appendChild(actions);

  if (!map) {
    showSentinelDetail(wrap);
    return undefined;
  }
  activePopup = new maplibregl.Popup({ closeButton: true, maxWidth: '330px', focusAfterOpen: false })
    .setLngLat([ev.lon, ev.lat])
    .setDOMContent(wrap)
    .addTo(map);
  activePopup.on('close', () => {
    if (activePopupEvent === ev) activePopupEvent = null;
  });
  ensurePopupInView();
  return ensurePopupInView;
}

function updateSummary(visible, allCount, hiddenLowMag) {
  const el = $('situation-summary');
  if (visible.length === 0) {
    el.textContent =
      hiddenLowMag > 0 && allCount > 0 && state.minMag > 0
        ? `Semua ${fmtNum.format(allCount)} gempa di bawah M${state.minMag.toFixed(1)} — longgarkan filter magnitudo untuk melihat gempa lokal.`
        : state.mode === 'live' && state.livePhase !== 'empty'
          ? 'Belum ada kejadian pada data/filter yang aktif; cakupan bisa tidak lengkap.'
          : 'Tidak ada kejadian tercatat dalam rentang ini.';
    return;
  }
  const crustalN = visible.filter((e) => e.regime === 'crustal').length;
  const megaN = visible.filter((e) => e.regime === 'megathrust').length;
  const slabN = visible.filter((e) => e.regime === 'intraslab').length;
  const feltN = visible.filter((e) => e.felt).length;

  const byProv = new Map();
  for (const e of visible) byProv.set(e.loc.province, (byProv.get(e.loc.province) || 0) + 1);
  const [topProv, topCnt] = [...byProv.entries()].sort((a, b) => b[1] - a[1])[0];

  const parts = [`${topCnt} kejadian di wilayah perkiraan ${topProv}`];
  parts.push(`Zona perkiraan: ${crustalN} kerak · ${megaN} dekat megathrust · ${slabN} lempeng dalam`);
  if (feltN > 0) parts.push(`${feltN} dirasakan`);
  el.textContent = `${parts.join(' · ')}.`;
}

function renderList(shallowList, deepList, known) {
  $('tab-shallow').textContent = known ? `Gempa dangkal (${fmtNum.format(shallowList.length)})` : 'Gempa dangkal';
  $('tab-deep').textContent = known ? `Gempa dalam (${fmtNum.format(deepList.length)})` : 'Gempa dalam';

  const items = (state.activeListTab === 'deep' ? deepList : shallowList).slice(0, 12);
  $('incident-empty').hidden = !known || items.length > 0;
  const ol = $('incident-list');
  ol.replaceChildren();

  const maxMag = Math.max(...items.map((i) => i.mag), 5.5);

  items.forEach((ev, idx) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';

    const head = document.createElement('div');
    head.className = 'inc-head';

    const idxSpan = document.createElement('span');
    idxSpan.className = 'inc-idx';
    idxSpan.textContent = String(idx + 1).padStart(2, '0');
    head.appendChild(idxSpan);

    const magBadge = document.createElement('span');
    magBadge.className = `mag-badge ${ev.regime}`;
    magBadge.textContent = `M${ev.mag.toFixed(1)}`;
    head.appendChild(magBadge);

    const top = document.createElement('span');
    top.className = 'inc-top';
    top.textContent = ev.place;
    head.appendChild(top);

    if (ev.felt) {
      const tag = document.createElement('span');
      tag.className = 'kind-badge felt';
      tag.textContent = 'Dirasakan';
      head.appendChild(tag);
    } else if (ev.src.includes('BMKG')) {
      const tag = document.createElement('span');
      tag.className = 'kind-badge bmkg';
      tag.textContent = 'BMKG';
      head.appendChild(tag);
    }

    const arrow = document.createElement('span');
    arrow.className = 'arrow-nudge';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    head.appendChild(arrow);

    const meta = document.createElement('span');
    meta.className = 'inc-meta';
    const structPart = ev.structureName ? ` · Dekat ${ev.structureName}` : ` · ${ev.loc.province}`;
    const distPart = state.userLoc
      ? ` · ${formatDistKm(haversineKm(state.userLoc.lat, state.userLoc.lon, ev.lat, ev.lon))}`
      : '';
    const timeLabel =
      state.mode === 'live' && Date.now() / 1000 - ev.ts < 3600 * 6
        ? `${formatTimeAgo(ev.ts)} (${formatZoneTime(ev.ts, ev.loc.tz)})`
        : formatZoneTime(ev.ts, ev.loc.tz);
    meta.textContent = `${Number(ev.depth).toFixed(0)} km${structPart}${distPart} · ${timeLabel}`;

    const bar = document.createElement('span');
    bar.className = `inc-bar ${ev.regime}`;
    bar.style.setProperty('--w', `${Math.max(12, Math.min(100, Math.round((ev.mag / maxMag) * 100)))}%`);

    b.append(head, meta, bar);
    b.addEventListener('click', () => flyToQuake(ev));
    li.appendChild(b);
    ol.appendChild(li);
  });
}

function updateLatestFeltBanner(events) {
  const banner = $('latest-felt');
  const hero = state.mode === 'replay'
    ? events.reduce((best, ev) => !best || (ev.mmi || 0) > (best.mmi || 0) ||
        ((ev.mmi || 0) === (best.mmi || 0) && ev.mag > best.mag) ? ev : best, null)
    : events[0];
  if (!hero) {
    banner.hidden = true;
    return;
  }

  banner.hidden = false;
  const mmiEl = $('latest-mmi');
  mmiEl.textContent = state.mode === 'replay' ? 'Arsip · kejadian pilihan' : 'Gempa terakhir';

  $('latest-ago').textContent = state.mode === 'replay' ? formatZoneTime(hero.ts, hero.loc.tz) : formatTimeAgo(hero.ts);
  $('latest-desc').textContent = `M${hero.mag.toFixed(1)} · ${Math.round(hero.depth)} km · ${hero.place}`;
  banner.onclick = () => flyToQuake(hero);
}

function setListTab(tab) {
  state.activeListTab = tab;
  for (const b of document.querySelectorAll('[data-list-tab]')) {
    b.setAttribute('aria-pressed', String(b.dataset.listTab === tab));
  }
  render(true);
}

function syncLayerFilters() {
  if (!map?.getLayer('quakes-shallow-core')) return;
  const reg = state.showRegimes;
  const allowedShallow = [];
  if (reg.crustal) allowedShallow.push('crustal');
  if (reg.megathrust) allowedShallow.push('megathrust');

  const shallowFilter =
    allowedShallow.length > 0
      ? ['in', ['get', 'regime'], ['literal', allowedShallow]]
      : ['==', ['get', 'regime'], '__none__'];

  map.setFilter('quakes-shallow-glow', shallowFilter);
  map.setFilter('quakes-shallow-core', shallowFilter);

  const deepVis = reg.intraslab ? 'visible' : 'none';
  map.setLayoutProperty('quakes-deep-ring', 'visibility', deepVis);

  const anyVisible = allowedShallow.length > 0 || reg.intraslab;
  const allowedAll = Object.entries(reg)
    .filter(([, on]) => on)
    .map(([k]) => k);
  map.setFilter(
    'quakes-felt-ring',
    allowedAll.length > 0
      ? [
          'all',
          ['in', ['get', 'regime'], ['literal', allowedAll]],
          ['any', ['>=', ['get', 'mmi'], 2], ['==', ['get', 'felt'], 1], ['>=', ['get', 'mag'], 5.5]]
        ]
      : ['==', ['get', 'regime'], '__none__']
  );
  map.setLayoutProperty('quakes-felt-ring', 'visibility', anyVisible ? 'visible' : 'none');

  const faultVis = state.showFaults ? 'visible' : 'none';
  if (map.getLayer('tectonics-line')) {
    map.setLayoutProperty('tectonics-glow', 'visibility', faultVis);
    map.setLayoutProperty('tectonics-line', 'visibility', faultVis);
  }
  if (map.getLayer('gem-faults-line')) {
    map.setLayoutProperty('gem-faults-line', 'visibility', state.showGemFaults ? 'visible' : 'none');
  }
  if (map.getLayer('pb2002-line')) {
    map.setLayoutProperty('pb2002-line', 'visibility', state.showPlates ? 'visible' : 'none');
  }
}

function syncHeadlineAndPulses() {
  updateLatestFeltBanner(state.renderedEvents.filter((e) => state.showRegimes[e.regime]));
  syncMapPulses();
}

function passesAreaFilters(ev, mapBounds) {
  if (state.depthBand === 'shallow' && ev.depth > 60) return false;
  if (state.depthBand === 'deep' && ev.depth <= 60) return false;
  return !mapBounds || mapBounds.contains([ev.lon, ev.lat]);
}

function render(forceList = true) {
  const available = state.mode === 'live' ? state.live : activeScenario();
  const src = map?.getSource('quakes');
  const mapBounds = state.filterBbox && map ? map.getBounds() : null;

  const rawAll = currentRawEvents();
  const visible = [];
  let hiddenLowMag = 0;

  for (const ev of rawAll) {
    if (state.minMag > 0 && ev.mag < state.minMag) {
      hiddenLowMag += 1;
      continue;
    }
    if (passesAreaFilters(ev, mapBounds)) visible.push(ev);
  }
  state.renderedEvents = visible;

  if (src) {
    src.setData(fc(visible.map((ev) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [ev.lon, ev.lat] },
      properties: {
        id: ev.id, mag: ev.mag, depth: ev.depth, regime: ev.regime, mmi: ev.mmi || 0, felt: ev.felt ? 1 : 0
      }
    }))));
    syncLayerFilters();
  }

  const shallowAll = visible.filter((e) => e.regime !== 'intraslab');
  const deepAll = visible.filter((e) => e.regime === 'intraslab');
  const feltCount = visible.filter((e) => e.felt).length;
  const maxMag = visible.length ? Math.max(...visible.map((e) => e.mag)) : null;

  const known = available && (rawAll.length > 0 || state.mode === 'replay' || state.livePhase === 'empty');
  $('stat-shallow').textContent = known ? fmtNum.format(shallowAll.length) : '–';
  $('stat-felt').textContent = known && state.mode === 'live' ? fmtNum.format(feltCount) : '–';
  $('stat-maxmag').textContent = maxMag !== null ? `M${maxMag.toFixed(1)}` : '–';

  syncHeadlineAndPulses();
  updateUserCard();
  if (available) updateSummary(visible, rawAll.length, hiddenLowMag);
  else $('situation-summary').textContent = state.mode === 'live' && state.livePhase === 'unavailable'
    ? 'Data gempa belum tersedia.'
    : '';
  renderAiBrief();
  renderDepthProfile(visible);
  renderSeismoLab();

  // Mode Langsung: urutkan kronologis terbaru di atas agar deteksi 2–5 menit terakhir langsung terlihat.
  const shallowSorted = [...shallowAll].sort((a, b) =>
    state.mode === 'replay' ? b.mag - a.mag || b.ts - a.ts : b.ts - a.ts
  );
  const deepSorted = [...deepAll].sort((a, b) =>
    state.mode === 'replay' ? b.mag - a.mag || b.ts - a.ts : b.ts - a.ts
  );

  const now = performance.now();
  if (forceList || now - state.lastListRender >= 220) {
    renderList(shallowSorted, deepSorted, known);
    state.lastListRender = now;
  }
}

// ---------- live & replay ----------
// Keep the archive and live requests independent.

setInterval(() => {
  if (state.mode === 'live' && !document.hidden) {
    liveFeed.load(state.hours, { background: true });
  }
}, 120000);

function buildSparkline(sc) {
  const svg = $('replay-spark');
  if (!svg) return;
  const p = getPalette();
  const bins = 48;
  const maxMagBin = new Array(bins).fill(0);
  const countBin = new Array(bins).fill(0);
  const spanSec = Math.max(1, sc.durationMin * 60);
  for (const e of sc.events) {
    const idx = Math.max(0, Math.min(bins - 1, Math.floor(((e.ts - sc.t0) / spanSec) * bins)));
    countBin[idx] += 1;
    maxMagBin[idx] = Math.max(maxMagBin[idx], e.mag);
  }
  const maxC = Math.max(...countBin, 1);
  const bw = 300 / bins;
  const rects = countBin.map((c, i) => {
    const h = c > 0 ? Math.max(3, Math.round((c / maxC) * 26)) : 1;
    const col = maxMagBin[i] >= 6.5 ? p.crustal : maxMagBin[i] >= 5.0 ? p.mega : p.svgSparkLow;
    return `<rect x="${(i * bw).toFixed(1)}" y="${30 - h}" width="${(bw - 0.9).toFixed(1)}" height="${h}" fill="${col}" />`;
  });
  svg.innerHTML = rects.join('');
}

function configureScenario(scenarioId, animateCam = true) {
  state.scenarioId = scenarioId;
  for (const b of document.querySelectorAll('[data-scenario]')) {
    b.setAttribute('aria-pressed', String(b.dataset.scenario === scenarioId));
  }
  const sc = activeScenario();
  if (!sc) return;

  const slider = $('replay-slider');
  slider.max = String(sc.durationMin);
  slider.value = String(sc.initialHours * 60);
  state.t = sc.initialHours * 60;
  buildSparkline(sc);
  $('replay-note').textContent = `${sc.title} · jendela aktif ${sc.windowHours} j (${sc.events.length} kejadian).`;

  if (animateCam) {
    map?.fitBounds(sc.bounds, {
      padding: getMapPadding(),
      maxZoom: 9,
      duration: reducedMotion() ? 0 : 900
    });
  }
  updateReplay(true);
}

async function loadReplay(token) {
  try {
    if (!state.replays) {
      $('replay-label').textContent = 'Memuat arsip…';
      const r = await fetch(REPLAY_URL);
      if (!r.ok) throw new Error('Arsip tidak tersedia');
      const data = await r.json();
      if (state.mode !== 'replay' || token !== state.replayToken) return;
      state.replays = data;
    }
    if (state.mode !== 'replay' || token !== state.replayToken) return;
    configureScenario(state.scenarioId, true);
  } catch {
    if (state.mode === 'replay' && token === state.replayToken) $('replay-label').textContent = 'Arsip belum dapat dimuat.';
  }
}

function updateReplay(forceList = false) {
  const sc = activeScenario();
  if (!sc) return;
  $('replay-label').textContent = formatZoneTime(sc.t0 + state.t * 60, 'WITA');
  $('replay-slider').value = String(Math.round(state.t));
  render(forceList);
}

function togglePlay(force) {
  if (force !== false && !activeScenario()) return;
  state.playing = force !== undefined ? force : !state.playing;
  $('replay-play').textContent = state.playing ? 'Jeda' : 'Putar';
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  if (state.playing) {
    const sc = activeScenario();
    const maxMin = sc ? sc.durationMin : 20000;
    state.timer = setInterval(() => {
      state.t += 45 * state.speed;
      if (state.t >= maxMin) {
        state.t = maxMin;
        togglePlay(false);
        updateReplay(true);
        return;
      }
      updateReplay(false);
    }, 55);
  }
}

function setMode(mode, animateCamera = true) {
  state.mode = mode;
  togglePlay(false);
  stopWaveSim();
  for (const b of document.querySelectorAll('[data-mode]')) {
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  }
  $('live-controls').hidden = mode !== 'live';
  $('replay-controls').hidden = mode !== 'replay';
  const lab = $('seismo-lab');
  if (lab) lab.open = mode === 'replay';
  syncEmscStream();
  if (mode === 'live') {
    if (animateCamera) focusRegion(state.activeRegion || 'nusantara', true);
    state.livePhase = undefined;
    liveFeed.load(state.hours);
  } else {
    liveFeed.cancel();
    $('retry-live').hidden = true;
    $('live-note').classList.remove('warn');
    $('live-note').textContent = 'Arsip · bukan laporan kejadian terkini';
    state.replayToken += 1;
    setRegionPressed('');
    render(true);
    loadReplay(state.replayToken);
  }
}

// ---------- event DOM ----------
$('retry-live').addEventListener('click', () => liveFeed.load(state.hours));
for (const b of document.querySelectorAll('[data-mode]')) {
  b.addEventListener('click', () => setMode(b.dataset.mode, true));
}
for (const b of document.querySelectorAll('[data-hours]')) {
  b.addEventListener('click', () => {
    state.hours = Number(b.dataset.hours);
    for (const x of document.querySelectorAll('[data-hours]')) x.setAttribute('aria-pressed', String(x === b));
    liveFeed.load(state.hours);
  });
}
for (const b of document.querySelectorAll('[data-scenario]')) {
  b.addEventListener('click', () => {
    togglePlay(false);
    configureScenario(b.dataset.scenario, true);
  });
}
for (const b of document.querySelectorAll('[data-region]')) {
  b.addEventListener('click', () => focusRegion(b.dataset.region, true));
}
for (const b of document.querySelectorAll('[data-list-tab]')) {
  b.addEventListener('click', () => setListTab(b.dataset.listTab));
}
for (const b of document.querySelectorAll('[data-regime]')) {
  b.addEventListener('click', () => {
    const k = b.dataset.regime;
    state.showRegimes[k] = !state.showRegimes[k];
    b.setAttribute('aria-pressed', String(state.showRegimes[k]));
    syncLayerFilters();
    syncHeadlineAndPulses();
    renderDepthProfile(state.renderedEvents);
    renderSeismoLab();
  });
}

for (const b of document.querySelectorAll('[data-brief-tab]')) {
  b.addEventListener('click', () => selectBriefTab(b.dataset.briefTab));
}

$('filter-mag-min')?.addEventListener('change', (e) => {
  state.minMag = Number(e.target.value) || 0;
  render(true);
});
$('filter-depth-band')?.addEventListener('change', (e) => {
  state.depthBand = e.target.value || 'all';
  render(true);
});
$('filter-bbox')?.addEventListener('change', (e) => {
  state.filterBbox = e.target.checked;
  render(true);
});
$('toggle-faults').addEventListener('change', (e) => {
  state.showFaults = e.target.checked;
  syncLayerFilters();
});
$('toggle-gem-faults')?.addEventListener('change', (e) => {
  state.showGemFaults = e.target.checked;
  syncLayerFilters();
});
$('toggle-plates')?.addEventListener('change', (e) => {
  state.showPlates = e.target.checked;
  syncLayerFilters();
});
$('toggle-emsc')?.addEventListener('change', (e) => {
  state.emscEnabled = e.target.checked;
  syncEmscStream();
});
$('btn-export-csv')?.addEventListener('click', () => exportCatalog('csv'));
$('btn-export-geojson')?.addEventListener('click', () => exportCatalog('geojson'));
$('wave-hud-stop')?.addEventListener('click', stopWaveSim);
$('emsc-toast-close')?.addEventListener('click', hideEmscToast);
$('emsc-toast-btn')?.addEventListener('click', () => {
  if (!emscToastEvent) return;
  const target = emscToastEvent;
  hideEmscToast();
  flyToQuake(target);
});

$('replay-slider').addEventListener('input', (e) => {
  togglePlay(false);
  state.t = Number(e.target.value);
  updateReplay(true);
});
$('replay-play').addEventListener('click', () => {
  const slider = $('replay-slider');
  if (state.t >= Number(slider.max)) state.t = 0;
  togglePlay();
});
$('replay-speed').addEventListener('click', () => {
  state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
  $('replay-speed').textContent = `${state.speed}×`;
});

function setTerrain3D(enabled) {
  const cb = $('toggle-3d');
  if (cb) cb.checked = enabled;
  if (!map) return;
  const dur = reducedMotion() ? 0 : 900;
  if (enabled) {
    map.setTerrain({ source: 'dem', exaggeration: 1.6 });
    map.setLayoutProperty('hillshade', 'visibility', 'visible');
    map.easeTo({ pitch: 60, duration: dur });
  } else {
    map.setTerrain(null);
    map.setLayoutProperty('hillshade', 'visibility', 'none');
    map.easeTo({ pitch: 0, duration: dur });
  }
}

function setImagery(enabled) {
  const cb = $('toggle-imagery');
  if (cb) cb.checked = enabled;
  if (!map) return;
  map.setLayoutProperty('imagery', 'visibility', enabled ? 'visible' : 'none');
  if (enabled) imageryFailover?.arm();
  else imageryFailover?.disarm();
}

$('toggle-3d').addEventListener('change', (e) => setTerrain3D(e.target.checked));
$('toggle-imagery').addEventListener('change', (e) => setImagery(e.target.checked));

function setPanelOpen(open) {
  panelEl.dataset.open = String(open);
  syncPanelChrome();
}
toggleBtn.addEventListener('click', () => setPanelOpen(panelEl.dataset.open !== 'true'));
reopenBtn.addEventListener('click', () => setPanelOpen(true));

// ---------- command palette (Ctrl+K / Cmd+K / /) ----------
const cmdDialog = $('cmd-palette');
const cmdInput = $('cmd-input');
const cmdList = $('cmd-list');
const cmdOpenBtn = $('cmd-open');
let cmdFiltered = [];
let cmdIndex = 0;

function getCommands() {
  const hasMap = Boolean(map);
  const is3d = Boolean($('toggle-3d')?.checked);
  const isSat = Boolean($('toggle-imagery')?.checked);
  const isDark = getActiveTheme() === 'dark';

  const regionDefs = [
    ['nusantara', 'Nusantara', 'indonesia semua busur'],
    ['sumatera', 'Sumatera', 'aceh mentawai semangko'],
    ['jawa_nusa', 'Jawa · Nusa', 'java bali lombok sumbawa'],
    ['sulawesi', 'Sulawesi', 'palu koro gorontalo'],
    ['maluku_banda', 'Maluku · Banda', 'ambon halmahera banda'],
    ['papua', 'Papua', 'sorong biak jayapura']
  ];

  const list = regionDefs.map(([id, label, kw]) => ({
    id: `region-${id}`,
    group: 'Wilayah',
    label,
    keywords: `${label} ${kw} region fokus`,
    hint: state.activeRegion === id ? 'Aktif' : '→',
    disabled: !hasMap,
    run: () => focusRegion(id, true)
  }));

  list.push(
    {
      id: 'mode-live',
      group: 'Mode',
      label: 'Mode Langsung',
      keywords: 'live real-time katalog bmkg usgs',
      hint: state.mode === 'live' ? 'Aktif' : '→',
      disabled: false,
      run: () => setMode('live', true)
    },
    {
      id: 'mode-replay',
      group: 'Mode',
      label: 'Replay Historis',
      keywords: 'arsip palu 2018 lombok 2018',
      hint: state.mode === 'replay' ? 'Aktif' : '→',
      disabled: false,
      run: () => setMode('replay', true)
    },
    {
      id: 'nav-penampang',
      group: 'Halaman',
      label: 'Buka Penampang B–B′',
      keywords: 'penampang cross section hiposenter 01',
      hint: '/penampang/',
      disabled: false,
      run: () => { window.location.href = '/penampang/'; }
    },
    {
      id: 'toggle-faults',
      group: 'Lapisan',
      label: 'Sesar & Palung',
      keywords: 'fault trench megathrust garis tektonik',
      hint: state.showFaults ? 'ON' : 'OFF',
      disabled: !hasMap,
      run: () => {
        const next = !state.showFaults;
        state.showFaults = next;
        const cb = $('toggle-faults');
        if (cb) cb.checked = next;
        syncLayerFilters();
      }
    },
    {
      id: 'toggle-gem-faults',
      group: 'Lapisan',
      label: 'Sesar GEM (GAF-DB)',
      keywords: 'gem active faults sesar aktif geojson',
      hint: state.showGemFaults ? 'ON' : 'OFF',
      disabled: !hasMap,
      run: () => {
        const next = !state.showGemFaults;
        state.showGemFaults = next;
        const cb = $('toggle-gem-faults');
        if (cb) cb.checked = next;
        syncLayerFilters();
      }
    },
    {
      id: 'toggle-plates',
      group: 'Lapisan',
      label: 'Batas Lempeng (PB2002)',
      keywords: 'plate boundaries batas lempeng tektonik pb2002',
      hint: state.showPlates ? 'ON' : 'OFF',
      disabled: !hasMap,
      run: () => {
        const next = !state.showPlates;
        state.showPlates = next;
        const cb = $('toggle-plates');
        if (cb) cb.checked = next;
        syncLayerFilters();
      }
    },
    {
      id: 'toggle-emsc',
      group: 'Lapisan',
      label: 'Aliran EMSC Real-Time',
      keywords: 'emsc websocket stream langsung',
      hint: state.emscEnabled ? 'ON' : 'OFF',
      disabled: false,
      run: () => {
        const next = !state.emscEnabled;
        state.emscEnabled = next;
        const cb = $('toggle-emsc');
        if (cb) cb.checked = next;
        syncEmscStream();
      }
    },
    {
      id: 'toggle-3d',
      group: 'Lapisan',
      label: 'Medan 3D',
      keywords: 'terrain dem elevasi pitch 3d',
      hint: is3d ? 'ON' : 'OFF',
      disabled: !hasMap,
      run: () => setTerrain3D(!is3d)
    },
    {
      id: 'toggle-sat',
      group: 'Lapisan',
      label: 'Satelit',
      keywords: 'imagery citra esri',
      hint: isSat ? 'ON' : 'OFF',
      disabled: !hasMap,
      run: () => setImagery(!isSat)
    },
    {
      id: 'export-csv',
      group: 'Ekspor',
      label: 'Export CSV (katalog terfilter)',
      keywords: 'export csv unduh download katalog spreadsheet',
      hint: 'CSV',
      disabled: false,
      run: () => exportCatalog('csv')
    },
    {
      id: 'export-geojson',
      group: 'Ekspor',
      label: 'Export GeoJSON (QGIS)',
      keywords: 'export geojson qgis unduh download spasial',
      hint: 'GeoJSON',
      disabled: false,
      run: () => exportCatalog('geojson')
    },
    {
      id: 'open-seismo-lab',
      group: 'Analitik',
      label: 'Buka Lab Seismologi (GR & Omori)',
      keywords: 'gutenberg richter omori utsu b-value lab statistik',
      hint: 'Buka',
      disabled: false,
      run: () => {
        setPanelOpen(true);
        const lab = $('seismo-lab');
        if (lab) {
          lab.open = true;
          renderSeismoLab();
          lab.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        }
      }
    },
    {
      id: 'filter-mag-4',
      group: 'Filter',
      label: 'Filter M 4.0+',
      keywords: 'magnitudo filter besar minimum 4',
      hint: state.minMag === 4 ? 'ON' : 'OFF',
      disabled: false,
      run: () => {
        state.minMag = state.minMag === 4 ? 0 : 4;
        const sel = $('filter-mag-min');
        if (sel) sel.value = String(state.minMag);
        render(true);
      }
    },
    {
      id: 'filter-mag-5',
      group: 'Filter',
      label: 'Filter M 5.0+',
      keywords: 'magnitudo filter besar minimum 5',
      hint: state.minMag === 5 ? 'ON' : 'OFF',
      disabled: false,
      run: () => {
        state.minMag = state.minMag === 5 ? 0 : 5;
        const sel = $('filter-mag-min');
        if (sel) sel.value = String(state.minMag);
        render(true);
      }
    },
    {
      id: 'toggle-theme',
      group: 'Tema',
      label: `Ganti tema (${isDark ? 'ke Newsprint' : 'ke Obsidian'})`,
      keywords: 'theme light dark obsidian newsprint terang gelap',
      hint: isDark ? 'Obsidian' : 'Newsprint',
      disabled: false,
      run: () => toggleTheme()
    }
  );

  return list;
}

function renderCmdList() {
  if (!cmdList) return;
  const q = (cmdInput?.value || '').trim().toLowerCase();
  const all = getCommands();
  cmdFiltered = q
    ? all.filter((c) => `${c.group} ${c.label} ${c.keywords}`.toLowerCase().includes(q))
    : all;

  if (cmdIndex >= cmdFiltered.length) cmdIndex = Math.max(0, cmdFiltered.length - 1);
  if (cmdIndex < 0) cmdIndex = 0;

  if (cmdFiltered.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'cmd-empty';
    empty.textContent = `Tidak ada perintah cocok untuk "${cmdInput.value.trim()}".`;
    cmdList.replaceChildren(empty);
    return;
  }

  const nodes = cmdFiltered.map((cmd, idx) => {
    const li = document.createElement('li');
    li.className = 'cmd-item';
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(idx === cmdIndex));
    if (cmd.disabled) li.setAttribute('aria-disabled', 'true');

    const left = document.createElement('span');
    left.className = 'cmd-item-left';
    const grp = document.createElement('span');
    grp.className = 'cmd-group';
    grp.textContent = cmd.group;
    const lbl = document.createElement('span');
    lbl.className = 'cmd-label';
    lbl.textContent = cmd.label;
    left.append(grp, lbl);

    const hint = document.createElement('span');
    hint.className = 'cmd-hint';
    hint.textContent = cmd.hint;

    li.append(left, hint);
    li.addEventListener('mouseenter', () => {
      cmdIndex = idx;
      syncCmdSelection();
    });
    li.addEventListener('click', () => runCmd(cmd));
    return li;
  });

  cmdList.replaceChildren(...nodes);
}

function syncCmdSelection() {
  if (!cmdList) return;
  const items = cmdList.querySelectorAll('.cmd-item');
  items.forEach((el, idx) => {
    el.setAttribute('aria-selected', String(idx === cmdIndex));
    if (idx === cmdIndex) el.scrollIntoView({ block: 'nearest' });
  });
}

function runCmd(cmd) {
  if (!cmd || cmd.disabled) return;
  closeCmdPalette();
  cmd.run();
}

function openCmdPalette() {
  if (!cmdDialog) return;
  cmdInput.value = '';
  cmdIndex = 0;
  renderCmdList();
  if (!cmdDialog.open) cmdDialog.showModal();
  cmdInput.focus();
}

function closeCmdPalette() {
  if (cmdDialog?.open) cmdDialog.close();
}

cmdOpenBtn?.addEventListener('click', openCmdPalette);
cmdInput?.addEventListener('input', () => {
  cmdIndex = 0;
  renderCmdList();
});
cmdInput?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (cmdFiltered.length > 0) {
      cmdIndex = (cmdIndex + 1) % cmdFiltered.length;
      syncCmdSelection();
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (cmdFiltered.length > 0) {
      cmdIndex = (cmdIndex - 1 + cmdFiltered.length) % cmdFiltered.length;
      syncCmdSelection();
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    runCmd(cmdFiltered[cmdIndex]);
  }
});
cmdDialog?.addEventListener('click', (e) => {
  if (e.target === cmdDialog) closeCmdPalette();
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (cmdDialog?.open) closeCmdPalette();
    else openCmdPalette();
    return;
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
    if (cmdDialog?.open) return;
    e.preventDefault();
    openCmdPalette();
  }
});

// ---------- posisi pengguna (Wi-Fi / GPS) ----------
const userPinEl = document.createElement('div');
userPinEl.className = 'user-pin-marker';
userPinEl.title = 'Posisi Anda';
let userMarker;
let geoReqSeq = 0;

function buildAccuracyGeoJson(lon, lat, radiusM) {
  if (!Number.isFinite(radiusM) || radiusM <= 0 || radiusM > 50000) return fc([]);
  const coords = [];
  const dLat = (radiusM / 6371000) * (180 / Math.PI);
  const dLon = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    coords.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  return fc([{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] }, properties: {} }]);
}

function nearestQuakeFrom(lat, lon) {
  let best = null;
  let bestKm = Infinity;
  for (const ev of state.renderedEvents) {
    const d = haversineKm(lat, lon, ev.lat, ev.lon);
    if (d < bestKm) {
      bestKm = d;
      best = ev;
    }
  }
  return best ? { event: best, distKm: bestKm } : null;
}

function showUserPopup() {
  const u = state.userLoc;
  if (!u || !map) return;
  if (activePopup) activePopup.remove();
  const el = document.createElement('div');
  el.className = 'pop';
  const loc = locateIndonesia(u.lat, u.lon);
  const ns = nearestStructure(u.lat, u.lon, null);
  const nq = nearestQuakeFrom(u.lat, u.lon);
  const rows = [
    ['Status', 'Posisi Anda (Wi-Fi / GPS)'],
    ['Wilayah', loc.province],
    ['Koordinat', `${u.lat.toFixed(4)}, ${u.lon.toFixed(4)}`]
  ];
  if (u.acc) rows.push(['Akurasi', formatAccuracy(u.acc)]);
  if (ns.structure) rows.push(['Sesar / Palung', `${ns.structure.name} (~${Math.round(ns.distKm)} km)`]);
  if (nq) rows.push(['Gempa Terdekat', `${formatDistKm(nq.distKm)} · M${nq.event.mag.toFixed(1)}`]);
  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    el.append(dt, dd);
  }
  activePopup = new maplibregl.Popup({ closeButton: true, maxWidth: '300px' })
    .setLngLat([u.lon, u.lat])
    .setDOMContent(el)
    .addTo(map);
}

userPinEl.addEventListener('click', (e) => {
  e.stopPropagation();
  showUserPopup();
});

function flyToUser() {
  const u = state.userLoc;
  if (!u || !map) return;
  setRegionPressed('');
  if (u.lon >= 62 && u.lon <= 162 && u.lat >= -45 && u.lat <= 40) {
    map.flyTo({
      center: [u.lon, u.lat],
      zoom: Math.max(map.getZoom(), 7.4),
      padding: getMapPadding(),
      duration: reducedMotion() ? 0 : 800
    });
  }
  showUserPopup();
}

function updateUserCard() {
  const card = $('user-loc-card');
  const u = state.userLoc;
  if (!card) return;
  if (!u) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const loc = locateIndonesia(u.lat, u.lon);
  const accStr = formatAccuracy(u.acc);
  $('user-loc-title').textContent = accStr ? `Posisi · ${loc.province} (${accStr})` : `Posisi · ${loc.province}`;

  const parts = [];
  const nq = nearestQuakeFrom(u.lat, u.lon);
  if (nq) {
    const shake = estimateLocalShake({
      mag: nq.event.mag,
      depthKm: nq.event.depth,
      epiDistKm: nq.distKm,
      regime: nq.event.regime
    });
    parts.push(`Terdekat ${formatDistKm(nq.distKm)} (M${nq.event.mag.toFixed(1)}, est. MMI ${shake.mmiRoman})`);
  }
  const ns = nearestStructure(u.lat, u.lon, null);
  if (ns.structure) parts.push(`${ns.structure.name} ~${Math.round(ns.distKm)} km`);
  $('user-loc-meta').textContent = parts.join(' · ') || `${u.lat.toFixed(3)}, ${u.lon.toFixed(3)}`;
}

function syncUserAccuracyLayer() {
  const src = map?.getSource('user-acc');
  if (!src) return;
  if (!state.userLoc) {
    src.setData(fc([]));
  } else {
    src.setData(buildAccuracyGeoJson(state.userLoc.lon, state.userLoc.lat, state.userLoc.acc));
  }
}

function resetLocateButtons() {
  const allowBtn = $('geo-allow');
  if (allowBtn) {
    allowBtn.disabled = false;
    allowBtn.textContent = 'Aktifkan Lokasi';
  }
  const pill = $('btn-locate');
  if (pill) {
    pill.textContent = state.userLoc ? '⌖ Posisi Aktif' : '⌖ Lokasi Saya';
    pill.setAttribute('aria-pressed', String(Boolean(state.userLoc)));
  }
}

function applyUserLocation(pos, shouldFly) {
  const lat = pos.coords.latitude;
  const lon = pos.coords.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  state.userLoc = { lat, lon, acc: Math.round(pos.coords.accuracy || 0) };
  $('geo-prompt').hidden = true;
  if (map) userMarker.setLngLat([lon, lat]).addTo(map);
  syncUserAccuracyLayer();
  resetLocateButtons();
  render(true);
  if (shouldFly) flyToUser();
}

function clearUserLocation() {
  geoReqSeq += 1;
  state.userLoc = null;
  userMarker?.remove();
  syncUserAccuracyLayer();
  resetLocateButtons();
  $('btn-locate').focus();
  render(true);
}

function dismissGeoPrompt() {
  geoReqSeq += 1;
  $('geo-prompt').hidden = true;
  resetLocateButtons();
  $('btn-locate').focus();
}

function showGeoError(err) {
  const prompt = $('geo-prompt');
  const sub = $('geo-prompt-sub');
  const msg =
    err?.code === 1
      ? 'Izin lokasi ditolak — aktifkan izin browser atau tutup kartu ini.'
      : 'Lokasi Wi-Fi / GPS tidak tersedia saat ini.';
  if (sub) sub.textContent = msg;
  if (prompt) prompt.hidden = false;
}

function requestUserLocation({ fly = true, fromPrompt = false } = {}) {
  if (!('geolocation' in navigator)) {
    showGeoError({ code: 2 });
    return;
  }
  const reqSeq = ++geoReqSeq;
  const allowBtn = $('geo-allow');
  if (allowBtn && fromPrompt) {
    allowBtn.disabled = true;
    allowBtn.textContent = 'Mencari lokasi…';
  }
  const pill = $('btn-locate');
  if (pill) pill.textContent = '⌖ Mencari…';

  let settled = false;
  navigator.geolocation.getCurrentPosition(
    (pos1) => {
      if (reqSeq !== geoReqSeq || settled) return;
      settled = true;
      applyUserLocation(pos1, fly);
    },
    () => {},
    { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
  );

  navigator.geolocation.getCurrentPosition(
    (pos2) => {
      if (reqSeq !== geoReqSeq) return;
      const better =
        !state.userLoc ||
        (Number.isFinite(pos2.coords.accuracy) && pos2.coords.accuracy < (state.userLoc.acc || Infinity));
      if (better) applyUserLocation(pos2, !settled && fly);
      settled = true;
      resetLocateButtons();
    },
    (err) => {
      if (reqSeq !== geoReqSeq) return;
      resetLocateButtons();
      if (!settled && !state.userLoc) showGeoError(err);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

$('geo-allow').addEventListener('click', () => requestUserLocation({ fly: true, fromPrompt: true }));
$('geo-close').addEventListener('click', dismissGeoPrompt);
$('user-loc-fly').addEventListener('click', flyToUser);
$('user-loc-clear').addEventListener('click', clearUserLocation);
$('btn-locate').addEventListener('click', () => {
  if (state.userLoc) {
    flyToUser();
  } else {
    $('geo-prompt-sub').textContent = 'Izin posisi dipakai untuk menghitung jarak di perangkat. Peta dapat bergeser ke sekitar Anda.';
    $('geo-prompt').hidden = false;
    $('geo-allow').focus();
  }
});

// ---------- layer peta ----------
function addMapLayers() {
  const p = getPalette();
  if (typeof map.setSky === 'function') {
    map.setSky(p.sky);
  }

  const labelLayer = map.getLayer('base-labels') ? 'base-labels' : undefined;
  map.addSource('imagery', {
    type: 'raster',
    tiles: [IMAGERY],
    tileSize: 256,
    maxzoom: 19,
    attribution: 'Citra: Esri, Maxar, Earthstar Geographics'
  });
  map.addLayer({ id: 'imagery', type: 'raster', source: 'imagery', layout: { visibility: 'none' } }, labelLayer);
  imageryFailover = attachTileFailover(map, 'imagery', IMAGERY_FALLBACK);
  if ($('toggle-imagery')?.checked) {
    map.setLayoutProperty('imagery', 'visibility', 'visible');
    imageryFailover.arm();
  }

  map.addSource('dem', { type: 'raster-dem', tiles: [TERRARIUM], encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
  map.addLayer(
    {
      id: 'hillshade',
      type: 'hillshade',
      source: 'dem',
      layout: { visibility: 'none' },
      paint: {
        'hillshade-shadow-color': p.hillshadeShadow,
        'hillshade-highlight-color': p.hillshadeHighlight,
        'hillshade-exaggeration': 0.45
      }
    },
    labelLayer
  );

  // 0. Batas lempeng PB2002 & Sesar aktif GEM GAF-DB (konteks spasial halus)
  map.addSource('pb2002', { type: 'geojson', data: '/data/pb2002-id.geojson' });
  map.addLayer({
    id: 'pb2002-line',
    type: 'line',
    source: 'pb2002',
    paint: {
      'line-color': p.plateBound,
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.0, 9, 1.8],
      'line-opacity': 0.52,
      'line-dasharray': [5, 3]
    }
  });

  map.addSource('gem-faults', { type: 'geojson', data: '/data/gem-faults-id.geojson' });
  map.addLayer({
    id: 'gem-faults-line',
    type: 'line',
    source: 'gem-faults',
    paint: {
      'line-color': p.gemFault,
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 9, 1.9],
      'line-opacity': 0.58
    }
  });

  // 1. Garis Zona Subduksi, Sesar Naik, & Sesar Kerak Darat
  map.addSource('tectonics', { type: 'geojson', data: TECTONIC_GEOJSON });
  map.addLayer(
    {
      id: 'tectonics-glow',
      type: 'line',
      source: 'tectonics',
      paint: {
        'line-color': ['match', ['get', 'kind'], 'megathrust', p.mega, 'thrust', p.felt, p.crustal],
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 4.5, 9, 8],
        'line-opacity': p.tectGlowOpacity,
        'line-blur': 2
      }
    }
  );
  map.addLayer(
    {
      id: 'tectonics-line',
      type: 'line',
      source: 'tectonics',
      paint: {
        'line-color': ['match', ['get', 'kind'], 'megathrust', p.mega, 'thrust', p.felt, p.crustal],
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.4, 9, 2.5],
        'line-opacity': 0.85,
        'line-dasharray': ['match', ['get', 'kind'], 'megathrust', ['literal', [4, 2.5]], 'thrust', ['literal', [3, 1.5, 1, 1.5]], ['literal', [1, 0]]]
      }
    }
  );

  // 2. Lingkaran akurasi posisi pengguna + Titik Gempa Bumi
  map.addSource('user-acc', { type: 'geojson', data: fc([]) });
  map.addLayer({
    id: 'user-acc-fill',
    type: 'fill',
    source: 'user-acc',
    paint: { 'fill-color': p.user, 'fill-opacity': 0.1 }
  });
  map.addLayer({
    id: 'user-acc-line',
    type: 'line',
    source: 'user-acc',
    paint: { 'line-color': p.user, 'line-width': 1.2, 'line-opacity': 0.5 }
  });

  map.addSource('quakes', { type: 'geojson', data: fc([]) });

  const shallowRadius = [
    'interpolate',
    ['linear'],
    ['zoom'],
    4, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 3.2, 5.0, 7.5, 7.5, 18],
    10, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 6.0, 5.0, 14, 7.5, 32]
  ];
  const shallowGlowRadius = [
    'interpolate',
    ['linear'],
    ['zoom'],
    4, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 7.0, 5.0, 16, 7.5, 36],
    10, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 13.0, 5.0, 28, 7.5, 64]
  ];
  const deepRadius = [
    'interpolate',
    ['linear'],
    ['zoom'],
    4, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 3.5, 5.0, 7.0, 7.5, 15],
    10, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 6.0, 5.0, 12, 7.5, 26]
  ];
  const feltRadius = [
    'interpolate',
    ['linear'],
    ['zoom'],
    4, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 7.5, 5.0, 13, 7.5, 25],
    10, ['interpolate', ['linear'], ['get', 'mag'], 2.5, 12.0, 5.0, 22, 7.5, 42]
  ];

  map.addLayer({
    id: 'quakes-felt-ring',
    type: 'circle',
    source: 'quakes',
    filter: ['any', ['>=', ['get', 'mmi'], 2], ['==', ['get', 'felt'], 1], ['>=', ['get', 'mag'], 5.5]],
    paint: {
      'circle-radius': feltRadius,
      'circle-color': 'transparent',
      'circle-stroke-width': 1.4,
      'circle-stroke-color': p.feltStroke,
      'circle-stroke-opacity': 0.72
    }
  });

  // Lempeng Dalam (>60 km) ditaruh di lapisan bawah
  map.addLayer({
    id: 'quakes-deep-ring',
    type: 'circle',
    source: 'quakes',
    filter: ['==', ['get', 'regime'], 'intraslab'],
    paint: {
      'circle-radius': deepRadius,
      'circle-color': p.deepFill,
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, 1.5, 9, 2.2],
      'circle-stroke-color': ['case', ['>', ['get', 'depth'], 300], p.slabDeep, p.slab],
      'circle-stroke-opacity': 0.92
    }
  });

  // Gempa Dangkal (Sesar Kerak & Megathrust) ditaruh di lapisan atas agar menonjol
  map.addLayer({
    id: 'quakes-shallow-glow',
    type: 'circle',
    source: 'quakes',
    filter: ['in', ['get', 'regime'], ['literal', ['crustal', 'megathrust']]],
    paint: {
      'circle-radius': shallowGlowRadius,
      'circle-color': ['case', ['==', ['get', 'regime'], 'crustal'], p.crustal, p.mega],
      'circle-blur': 0.9,
      'circle-opacity': 0.34
    }
  });

  map.addLayer({
    id: 'quakes-shallow-core',
    type: 'circle',
    source: 'quakes',
    filter: ['in', ['get', 'regime'], ['literal', ['crustal', 'megathrust']]],
    paint: {
      'circle-radius': shallowRadius,
      'circle-color': ['case', ['==', ['get', 'regime'], 'crustal'], p.crustal, p.mega],
      'circle-opacity': 0.94,
      'circle-stroke-width': 1,
      'circle-stroke-color': p.quakeStroke
    }
  });

  const interactiveQuakes = ['quakes-shallow-core', 'quakes-deep-ring'];
  for (const lid of [...interactiveQuakes, 'tectonics-line', 'gem-faults-line']) {
    map.on('mouseenter', lid, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', lid, () => {
      map.getCanvas().style.cursor = '';
    });
  }

  map.on('click', interactiveQuakes, (e) => {
    const id = e.features[0]?.properties?.id;
    const ev = state.renderedEvents.find((x) => x.id === id);
    if (ev) showQuakePopup(ev);
  });

  map.on('click', 'tectonics-line', (e) => {
    if (map.queryRenderedFeatures(e.point, { layers: interactiveQuakes }).length > 0) return;
    const props = e.features[0]?.properties;
    if (!props) return;
    if (activePopup) activePopup.remove();
    activePopupEvent = null;
    const el = document.createElement('div');
    el.className = 'pop';
    const typeLabel =
      props.kind === 'megathrust'
        ? 'Zona Subduksi / Megathrust'
        : props.kind === 'thrust'
          ? 'Sesar Naik Belakang Busur'
          : 'Sesar Aktif Kerak Darat';
    for (const [k, v] of [
      ['Struktur', props.name],
      ['Tipe', typeLabel],
      ['Laju Geser', props.rate],
      ['Catatan', props.note]
    ]) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      el.append(dt, dd);
    }
    activePopup = new maplibregl.Popup({ closeButton: true, maxWidth: '300px' })
      .setLngLat(e.lngLat)
      .setDOMContent(el)
      .addTo(map);
  });

  map.on('click', 'gem-faults-line', (e) => {
    if (map.queryRenderedFeatures(e.point, { layers: [...interactiveQuakes, 'tectonics-line'] }).length > 0) return;
    const props = e.features[0]?.properties;
    if (!props) return;
    if (activePopup) activePopup.remove();
    activePopupEvent = null;
    const el = document.createElement('dl');
    el.className = 'pop';
    const srcText = props.catalog ? `GEM GAF-DB (${props.catalog}) · CC-BY-SA` : 'GEM GAF-DB · CC-BY-SA';
    for (const [k, v] of [
      ['Nama Sesar', props.name || 'Segmen sesar tidak bernama'],
      ['Kinematika', props.slip_type || '–'],
      ['Laju Geser', props.net_slip_rate || '–'],
      ['Arah Dip', props.dip_dir || '–'],
      ['Sumber', srcText]
    ]) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = String(v);
      el.append(dt, dd);
    }
    activePopup = new maplibregl.Popup({ closeButton: true, maxWidth: '300px' })
      .setLngLat(e.lngLat)
      .setDOMContent(el)
      .addTo(map);
  });

  map.on('moveend', () => {
    if (state.filterBbox) render(true);
  });

  waveSim = createWaveSimulator({
    map,
    getPalette,
    reducedMotion,
    onTick: (info) => updateWaveHud(info),
    onEnd: () => hideWaveHud()
  });

  syncLayerFilters();
  syncUserAccuracyLayer();
}

window.addEventListener('quake-theme-change', (e) => {
  applyMapTheme(e.detail?.theme);
  if (cmdDialog?.open) renderCmdList();
});
window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', syncMapPulses);

setMode('live', false);
startSentinelMap(() => ({
  container: 'map',
  style: STYLE,
  bounds: isMobile() ? MOBILE_INITIAL_BOUNDS : REGIONS[0].bounds,
  fitBoundsOptions: { padding: getMapPadding(), maxZoom: 6 },
  maxBounds: INDONESIA_MAX_BOUNDS,
  maxPitch: 78,
  attributionControl: { compact: true, customAttribution: 'BMKG InaTEWS · USGS ComCat · EMSC · GEM GAF-DB (CC-BY-SA) · PB2002 · AWS Terrain' }
}), (readyMap, library) => {
  map = readyMap;
  maplibregl = library;
  userMarker = new maplibregl.Marker({ element: userPinEl, anchor: 'center' });
  addMapLayers();
  applyMapTheme(getActiveTheme());
  for (const control of document.querySelectorAll('[data-map-control]')) control.disabled = false;
  const scenario = state.mode === 'replay' && activeScenario();
  if (scenario) map.fitBounds(scenario.bounds, { padding: getMapPadding(), duration: 0 });
  if (state.userLoc) userMarker.setLngLat([state.userLoc.lon, state.userLoc.lat]).addTo(map);
  render(true);
}, () => {
  baseTilesFailover?.cleanup();
  baseTilesFailover = null;
  baseLabelsFailover?.cleanup();
  baseLabelsFailover = null;
  imageryFailover?.cleanup();
  imageryFailover = null;
  stopWaveSim();
  waveSim = null;
  map = undefined;
  pulseMarkers.clear();
  userMarker = undefined;
  activePopup = null;
  activePopupEvent = null;
  pendingPopupMoveEnd = null;
  $('map-note').hidden = false;
  for (const control of document.querySelectorAll('[data-map-control]')) control.disabled = true;
  setPanelOpen(true);
}, (createdMap) => {
  rebindBaseTileFailovers(createdMap, initialPalette);
});
