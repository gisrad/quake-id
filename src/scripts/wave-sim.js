/**
 * Homogeneous P-wave & S-wave educational propagation simulator for MapLibre GL.
 * Pure ESM, zero external dependencies.
 */

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const CIRCLE_STEPS = 72;
const VP_KM_S = 6.0;
const VS_KM_S = 3.5;
const MAX_RADIUS_KM = 1200;

const SRC_P = 'wave-sim-p';
const SRC_S = 'wave-sim-s';
const LAYER_P = 'wave-sim-p-line';
const LAYER_S = 'wave-sim-s-line';

function emptyCollection() {
  return { type: 'FeatureCollection', features: [] };
}

function geodesicCircle(lonDeg, latDeg, radiusKm, steps = CIRCLE_STEPS) {
  if (!(radiusKm > 0)) return emptyCollection();
  const angDist = Math.min(Math.PI - 1e-4, radiusKm / EARTH_RADIUS_KM);
  const lat1 = latDeg * DEG_TO_RAD;
  const lon1 = lonDeg * DEG_TO_RAD;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAd = Math.sin(angDist);
  const cosAd = Math.cos(angDist);

  const ring = [];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * Math.PI * 2;
    const sinLat2 = sinLat1 * cosAd + cosLat1 * sinAd * Math.cos(bearing);
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
    const lon2 = lon1 + Math.atan2(Math.sin(bearing) * sinAd * cosLat1, cosAd - sinLat1 * sinLat2);
    ring.push([lon2 * RAD_TO_DEG, lat2 * RAD_TO_DEG]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { radiusKm },
        geometry: {
          type: 'LineString',
          coordinates: ring,
        },
      },
    ],
  };
}

function haversineKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function pickColors(getPalette) {
  const p = typeof getPalette === 'function' ? getPalette() || {} : {};
  return {
    pColor: p.slab || '#5cc8ff',
    sColor: p.crustal || '#ff5c6c',
  };
}

/**
 * Create a lazy MapLibre P/S wavefront simulator.
 *
 * @param {{
 *   map: any,
 *   getPalette?: () => Record<string, string>,
 *   reducedMotion?: () => boolean,
 *   onTick?: (state: { elapsedSec: number, radiusPKm: number, radiusSKm: number, tP: number | null, tS: number | null, spLead: number | null, staticMode: boolean }) => void,
 *   onEnd?: () => void,
 * }} opts
 */
export function createWaveSimulator({ map, getPalette, reducedMotion, onTick, onEnd } = {}) {
  let active = false;
  let rafId = null;
  let initialized = false;
  let startWallMs = 0;
  let simSpeed = 12;
  let origin = null;
  let userArrivals = { tP: null, tS: null, spLead: null };

  function ensureLayers() {
    if (!map || initialized) return Boolean(initialized);
    if (typeof map.getSource !== 'function' || typeof map.addSource !== 'function') return false;

    const { pColor, sColor } = pickColors(getPalette);

    if (!map.getSource(SRC_P)) {
      map.addSource(SRC_P, { type: 'geojson', data: emptyCollection() });
    }
    if (!map.getSource(SRC_S)) {
      map.addSource(SRC_S, { type: 'geojson', data: emptyCollection() });
    }

    if (!map.getLayer(LAYER_P)) {
      map.addLayer({
        id: LAYER_P,
        type: 'line',
        source: SRC_P,
        paint: {
          'line-color': pColor,
          'line-width': 2.2,
          'line-opacity': 0.9,
          'line-dasharray': [3, 2],
        },
      });
    }

    if (!map.getLayer(LAYER_S)) {
      map.addLayer({
        id: LAYER_S,
        type: 'line',
        source: SRC_S,
        paint: {
          'line-color': sColor,
          'line-width': 2.8,
          'line-opacity': 0.92,
        },
      });
    }

    initialized = true;
    return true;
  }

  function setWaveData(radiusPKm, radiusSKm) {
    if (!map || !origin) return;
    const pSrc = map.getSource?.(SRC_P);
    const sSrc = map.getSource?.(SRC_S);
    if (pSrc?.setData) pSrc.setData(geodesicCircle(origin.lon, origin.lat, radiusPKm));
    if (sSrc?.setData) sSrc.setData(geodesicCircle(origin.lon, origin.lat, radiusSKm));
  }

  function clearWaveData() {
    const pSrc = map?.getSource?.(SRC_P);
    const sSrc = map?.getSource?.(SRC_S);
    if (pSrc?.setData) pSrc.setData(emptyCollection());
    if (sSrc?.setData) sSrc.setData(emptyCollection());
  }

  function cancelFrame() {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
  }

  function computeUserArrivals(ev, userLoc) {
    if (
      !userLoc ||
      !Number.isFinite(Number(userLoc.lon)) ||
      !Number.isFinite(Number(userLoc.lat))
    ) {
      return { tP: null, tS: null, spLead: null };
    }
    const epiKm = haversineKm(ev.lon, ev.lat, Number(userLoc.lon), Number(userLoc.lat));
    const depthKm = Math.max(0, Number.isFinite(Number(ev.depth)) ? Number(ev.depth) : 10);
    const hypDist = Math.hypot(epiKm, depthKm);
    const tP = hypDist / VP_KM_S;
    const tS = hypDist / VS_KM_S;
    return { tP, tS, spLead: tS - tP };
  }

  function tick(nowMs) {
    if (!active || !origin) return;
    const elapsedSec = Math.max(0, ((nowMs - startWallMs) / 1000) * simSpeed);
    const radiusPKm = elapsedSec * VP_KM_S;
    const radiusSKm = elapsedSec * VS_KM_S;

    setWaveData(Math.min(radiusPKm, MAX_RADIUS_KM), Math.min(radiusSKm, MAX_RADIUS_KM));

    if (typeof onTick === 'function') {
      onTick({
        elapsedSec,
        radiusPKm,
        radiusSKm,
        ...userArrivals,
        staticMode: false,
      });
    }

    if (radiusPKm >= MAX_RADIUS_KM && radiusSKm >= MAX_RADIUS_KM) {
      active = false;
      cancelFrame();
      if (typeof onEnd === 'function') onEnd();
      return;
    }

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(tick);
    }
  }

  function start(ev, userLoc = null, opts = {}) {
    if (!ev || !Number.isFinite(Number(ev.lon)) || !Number.isFinite(Number(ev.lat))) return false;
    stop();
    if (!ensureLayers()) return false;

    origin = {
      lon: Number(ev.lon),
      lat: Number(ev.lat),
      depth: Number.isFinite(Number(ev.depth)) ? Number(ev.depth) : 10,
    };
    userArrivals = computeUserArrivals(origin, userLoc);
    simSpeed = opts.realtime ? 1 : 12;
    active = true;

    const isReduced = typeof reducedMotion === 'function' ? Boolean(reducedMotion()) : false;
    if (isReduced) {
      const elapsedSec = 30;
      const radiusPKm = elapsedSec * VP_KM_S;
      const radiusSKm = elapsedSec * VS_KM_S;
      setWaveData(radiusPKm, radiusSKm);
      if (typeof onTick === 'function') {
        onTick({
          elapsedSec,
          radiusPKm,
          radiusSKm,
          ...userArrivals,
          staticMode: true,
        });
      }
      return true;
    }

    startWallMs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(tick);
    } else {
      tick(startWallMs);
    }
    return true;
  }

  function stop() {
    cancelFrame();
    active = false;
    origin = null;
    clearWaveData();
  }

  function updateTheme() {
    if (!map || !initialized) return;
    const { pColor, sColor } = pickColors(getPalette);
    if (map.getLayer?.(LAYER_P)) {
      map.setPaintProperty(LAYER_P, 'line-color', pColor);
    }
    if (map.getLayer?.(LAYER_S)) {
      map.setPaintProperty(LAYER_S, 'line-color', sColor);
    }
  }

  function isActive() {
    return active;
  }

  return {
    start,
    stop,
    updateTheme,
    isActive,
  };
}
