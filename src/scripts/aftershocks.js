// Aftershock selection in space, time and magnitude. Pure ESM, no DOM.
import { haversineKm } from './tectonics.js';

const DAY = 86400;

/** Twice the subsurface rupture length (Wells & Coppersmith 1994, all slip types), at least 50 km. */
export function aftershockRadiusKm(mag) {
  return Math.max(50, 2 * 10 ** (-2.44 + 0.59 * mag));
}

/**
 * Days until the catalog is complete down to mc again after a large event,
 * from Mc(t) = M - 4.5 - 0.75 log10(t) (Helmstetter et al. 2006).
 */
export function completeAfterDays(mainMag, mc) {
  return Math.max(1e-3, 10 ** ((mainMag - 4.5 - mc) / 0.75));
}

/** Maximum curvature, as in computeGutenbergRichter. Null below minCount events. */
export function estimateMc(mags, minCount = 25) {
  if (mags.length < minCount) return null;
  const bins = new Map();
  for (const m of mags) {
    const k = Math.round(m * 10);
    bins.set(k, (bins.get(k) || 0) + 1);
  }
  let mode = null;
  let most = 0;
  for (const [k, n] of [...bins].sort((a, b) => a[0] - b[0])) {
    if (n > most) {
      most = n;
      mode = k;
    }
  }
  return mode / 10;
}

/**
 * Select the aftershocks of the largest event in a list.
 *
 * The window ends at `until`, after `days`, or at the next event in the radius that is at least
 * as large as the mainshock, since that one opens a sequence of its own.
 *
 * @param {Array<{ ts: number, mag: number, lat: number, lon: number }>} events ts in Unix seconds
 * @param {{ until: number, days?: number, fallbackMc?: number }} opts until: end of observation, Unix seconds
 */
export function selectAftershocks(events, { until, days = 30, fallbackMc = 4.7 }) {
  let mainshock = events[0];
  for (const e of events) {
    if (e.mag > mainshock.mag || (e.mag === mainshock.mag && e.ts < mainshock.ts)) mainshock = e;
  }
  const radiusKm = aftershockRadiusKm(mainshock.mag);
  let endDays = Math.min(days, (until - mainshock.ts) / DAY);

  const near = events
    .map((e) => ({ t: (e.ts - mainshock.ts) / DAY, mag: e.mag, lat: e.lat, lon: e.lon }))
    .filter((e) => e.t > 0 && e.t <= endDays && haversineKm(mainshock.lat, mainshock.lon, e.lat, e.lon) <= radiusKm)
    .sort((a, b) => a.t - b.t);
  const next = near.find((e) => e.mag >= mainshock.mag);
  if (next) endDays = next.t;

  const mc = estimateMc(near.map((e) => e.mag)) ?? fallbackMc;
  const startDays = completeAfterDays(mainshock.mag, mc);
  const tDays = near
    .filter((e) => e !== next && e.mag >= mc - 1e-9 && e.t >= startDays && e.t <= endDays)
    .map((e) => e.t);

  return { mainshock, radiusKm, mc, startDays, endDays, nNear: near.length, tDays };
}
