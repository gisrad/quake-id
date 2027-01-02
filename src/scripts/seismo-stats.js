/**
 * Quantitative seismology utilities (pure ESM, zero external dependencies).
 * - Gutenberg-Richter Frequency-Magnitude Distribution (MAXC + Aki-Utsu MLE + Shi & Bolt 1982)
 * - Omori-Utsu Aftershock Decay (continuous-time Poisson MLE on [T1, T2])
 * - Theme-aware pure SVG DOM renderers for Obsidian Gallery & Warm Newsprint
 */

import { selectAftershocks } from './aftershocks.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LN10 = 2.302585092994046;

const DEFAULT_PALETTE = {
  svgGrid: '#2a2926',
  svgLabel: '#b5afa5',
  crustal: '#ff5c6c',
  mega: '#ffb020',
  user: '#34d399',
  slab: '#5cc8ff',
};

function mergePalette(palette) {
  return { ...DEFAULT_PALETTE, ...(palette || {}) };
}

function roundTo(val, digits = 4) {
  const f = Math.pow(10, digits);
  return Math.round(val * f) / f;
}

/**
 * Compute Gutenberg-Richter (a, b, Mc, sigmaB) using MAXC + Aki-Utsu MLE.
 *
 * @param {number[]} magnitudes
 * @param {{ binWidth?: number, minAboveMc?: number, mcCorrection?: number }} [opts]
 */
export function computeGutenbergRichter(magnitudes, opts = {}) {
  const binWidth = Number.isFinite(opts.binWidth) && opts.binWidth > 0 ? opts.binWidth : 0.1;
  const minAboveMc = Number.isFinite(opts.minAboveMc) && opts.minAboveMc > 0 ? Math.floor(opts.minAboveMc) : 30;
  const mcCorrection = Number.isFinite(opts.mcCorrection) ? opts.mcCorrection : 0;

  const mags = [];
  if (Array.isArray(magnitudes)) {
    for (let i = 0; i < magnitudes.length; i += 1) {
      const m = Number(magnitudes[i]);
      if (Number.isFinite(m)) mags.push(m);
    }
  }

  const nTotal = mags.length;
  const insufficientReason = `Sampel belum cukup (perlu ≥ ${minAboveMc} kejadian pada M ≥ Mc)`;

  if (nTotal === 0) {
    return {
      valid: false,
      reason: insufficientReason,
      nTotal: 0,
      nAboveMc: 0,
      mc: null,
      b: null,
      sigmaB: null,
      a: null,
      bins: [],
      maxMag: null,
    };
  }

  const counts = new Map();
  let minIdx = Infinity;
  let maxIdx = -Infinity;
  let maxMag = -Infinity;

  for (let i = 0; i < nTotal; i += 1) {
    const m = mags[i];
    if (m > maxMag) maxMag = m;
    const idx = Math.round(m / binWidth);
    if (idx < minIdx) minIdx = idx;
    if (idx > maxIdx) maxIdx = idx;
    counts.set(idx, (counts.get(idx) || 0) + 1);
  }

  const bins = [];
  let runningCum = 0;
  for (let idx = maxIdx; idx >= minIdx; idx -= 1) {
    const inc = counts.get(idx) || 0;
    runningCum += inc;
    bins.push({
      m: roundTo(idx * binWidth, 4),
      inc,
      cum: runningCum,
      fitCum: null,
    });
  }
  bins.reverse();

  // MAXC: bin with maximum incremental count; tie-break to higher magnitude bin for stability
  let bestInc = -1;
  let mcRaw = bins[0].m;
  for (let i = 0; i < bins.length; i += 1) {
    if (bins[i].inc >= bestInc) {
      bestInc = bins[i].inc;
      mcRaw = bins[i].m;
    }
  }

  const mc = roundTo(mcRaw + mcCorrection, 4);
  const above = mags.filter((m) => m >= mc - 1e-9);
  const nAboveMc = above.length;

  if (nAboveMc < minAboveMc) {
    return {
      valid: false,
      reason: insufficientReason,
      nTotal,
      nAboveMc,
      mc,
      b: null,
      sigmaB: null,
      a: null,
      bins,
      maxMag: roundTo(maxMag, 4),
    };
  }

  let sum = 0;
  for (let i = 0; i < nAboveMc; i += 1) sum += above[i];
  const mean = sum / nAboveMc;

  // Aki-Utsu (1965) MLE with binning correction (mc - binWidth / 2)
  const b = Math.LOG10E / Math.max(0.05, mean - (mc - binWidth / 2));

  // Shi & Bolt (1982) uncertainty estimate
  let sumSqDev = 0;
  for (let i = 0; i < nAboveMc; i += 1) {
    const d = above[i] - mean;
    sumSqDev += d * d;
  }
  const sigmaB = nAboveMc > 1 ? 2.302585 * b * b * Math.sqrt(sumSqDev / (nAboveMc * (nAboveMc - 1))) : null;

  const a = Math.log10(nAboveMc) + b * mc;

  for (let i = 0; i < bins.length; i += 1) {
    if (bins[i].m >= mc - 1e-9) {
      bins[i].fitCum = Math.pow(10, a - b * bins[i].m);
    }
  }

  return {
    valid: true,
    reason: null,
    nTotal,
    nAboveMc,
    mc,
    b,
    sigmaB,
    a,
    bins,
    maxMag: roundTo(maxMag, 4),
  };
}

function omoriIntegral(c, p, t1, t2) {
  if (Math.abs(p - 1) < 1e-5) {
    return Math.log((t2 + c) / (t1 + c));
  }
  const oneMinusP = 1 - p;
  return (Math.pow(t2 + c, oneMinusP) - Math.pow(t1 + c, oneMinusP)) / oneMinusP;
}

function omoriLogLik(c, p, tDays, t1, t2) {
  const n = tDays.length;
  const integral = omoriIntegral(c, p, t1, t2);
  if (!Number.isFinite(integral) || integral <= 0) {
    return { ll: -Infinity, K: NaN };
  }
  const K = n / integral;
  if (!Number.isFinite(K) || K <= 0) {
    return { ll: -Infinity, K: NaN };
  }
  let sumLog = 0;
  for (let i = 0; i < n; i += 1) {
    sumLog += Math.log(tDays[i] + c);
  }
  const ll = n * Math.log(K) - p * sumLog - n;
  return { ll, K };
}

/**
 * Compute Omori-Utsu modified decay parameters (K, c, p) via continuous-time Poisson MLE.
 *
 * When every event has coordinates, aftershocks are limited by distance from the mainshock,
 * completeness and the observation window (see aftershocks.js). Without coordinates all later
 * events count.
 *
 * @param {Array<{ ts: number, mag: number, lat?: number, lon?: number }>} events
 * @param {{ minAftershocks?: number, until?: number }} [opts] until: end of observation in Unix
 *   seconds; defaults to the last event
 */
export function computeOmoriUtsu(events, opts = {}) {
  const minAftershocks =
    Number.isFinite(opts.minAftershocks) && opts.minAftershocks > 0 ? Math.floor(opts.minAftershocks) : 25;
  let insufficientReason = `Gempa susulan belum cukup (perlu ≥ ${minAftershocks} kejadian pascagempa utama)`;

  const norm = [];
  if (Array.isArray(events)) {
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;
      let ts = Number(ev.ts);
      const mag = Number(ev.mag);
      if (!Number.isFinite(ts) || !Number.isFinite(mag)) continue;
      if (ts > 1e11) ts /= 1000;
      norm.push({ ts, mag, lat: Number(ev.lat ?? NaN), lon: Number(ev.lon ?? NaN) });
    }
  }

  if (norm.length === 0) {
    return {
      valid: false,
      reason: insufficientReason,
      mainshock: null,
      nAftershocks: 0,
      spanDays: 0,
      K: null,
      c: null,
      p: null,
      r2: null,
      bins: [],
    };
  }

  // Mainshock: max magnitude; earliest ts on tie
  let mainshock = norm[0];
  for (let i = 1; i < norm.length; i += 1) {
    const ev = norm[i];
    if (ev.mag > mainshock.mag || (ev.mag === mainshock.mag && ev.ts < mainshock.ts)) {
      mainshock = ev;
    }
  }

  const located = norm.every((e) => Number.isFinite(e.lat) && Number.isFinite(e.lon));
  const lastTs = norm.reduce((max, e) => Math.max(max, e.ts), -Infinity);
  const until = Number.isFinite(opts.until) ? opts.until : lastTs;
  const selection = located ? selectAftershocks(norm, { until }) : null;
  if (selection) {
    const km = Math.round(selection.radiusKm);
    insufficientReason = `Gempa susulan belum cukup: ${selection.tDays.length} dari ≥ ${minAftershocks} kejadian M ≥ ${selection.mc.toFixed(1).replace('.', ',')} dalam radius ${km} km dari gempa utama`;
  }

  const tDays = selection
    ? selection.tDays
    : norm
        .filter((e) => e.ts > mainshock.ts)
        .map((e) => (e.ts - mainshock.ts) / 86400)
        .sort((x, y) => x - y);
  const minT = tDays[0];
  const maxT = tDays[tDays.length - 1];

  const nAftershocks = tDays.length;
  const spanDays = nAftershocks > 0 ? maxT : 0;

  if (nAftershocks < minAftershocks || !(maxT > 0)) {
    return {
      valid: false,
      reason: insufficientReason,
      mainshock,
      nAftershocks,
      spanDays,
      K: null,
      c: null,
      p: null,
      r2: null,
      bins: [],
    };
  }

  const t1 = selection ? selection.startDays : Math.max(1e-4, minT * 0.5);
  const t2 = selection ? selection.endDays : maxT;
  if (!(t2 > t1)) {
    return {
      valid: false,
      reason: insufficientReason,
      mainshock,
      nAftershocks,
      spanDays,
      K: null,
      c: null,
      p: null,
      r2: null,
      bins: [],
    };
  }

  // Coarse 2D grid: p in [0.55, 1.75] step 0.05; c log-spaced in [0.005, 1.5] (20 steps)
  let bestP = 1.0;
  let bestC = 0.05;
  let bestLl = -Infinity;
  let bestK = NaN;

  const cSteps = 20;
  const cMin = 0.005;
  const cMax = 1.5;
  const cGrid = [];
  for (let j = 0; j < cSteps; j += 1) {
    cGrid.push(cMin * Math.pow(cMax / cMin, j / (cSteps - 1)));
  }

  for (let p = 0.55; p <= 1.7501; p += 0.05) {
    const pp = roundTo(p, 4);
    for (let j = 0; j < cGrid.length; j += 1) {
      const cc = cGrid[j];
      const res = omoriLogLik(cc, pp, tDays, t1, t2);
      if (res.ll > bestLl) {
        bestLl = res.ll;
        bestP = pp;
        bestC = cc;
        bestK = res.K;
      }
    }
  }

  // 2-stage local coordinate refinement (+-0.05 -> +-0.005)
  const stages = [
    { half: 0.05, step: 0.01 },
    { half: 0.005, step: 0.001 },
  ];

  for (let s = 0; s < stages.length; s += 1) {
    const { half, step } = stages[s];
    for (let iter = 0; iter < 3; iter += 1) {
      let improved = false;
      const pCenter = bestP;
      for (let dp = -half; dp <= half + 1e-9; dp += step) {
        const pp = Math.min(2.2, Math.max(0.4, pCenter + dp));
        const res = omoriLogLik(bestC, pp, tDays, t1, t2);
        if (res.ll > bestLl + 1e-12) {
          bestLl = res.ll;
          bestP = pp;
          bestK = res.K;
          improved = true;
        }
      }
      const cCenter = bestC;
      for (let dc = -half; dc <= half + 1e-9; dc += step) {
        const cc = Math.min(10, Math.max(1e-4, cCenter + dc));
        const res = omoriLogLik(cc, bestP, tDays, t1, t2);
        if (res.ll > bestLl + 1e-12) {
          bestLl = res.ll;
          bestC = cc;
          bestK = res.K;
          improved = true;
        }
      }
      if (!improved) break;
    }
  }

  // Log-spaced rate bins (10-14 bins)
  const nBins = Math.max(10, Math.min(14, Math.round(Math.sqrt(nAftershocks) * 1.4)));
  const ratio = t2 / t1;
  const bins = [];
  for (let k = 0; k < nBins; k += 1) {
    const e0 = t1 * Math.pow(ratio, k / nBins);
    const e1 = t1 * Math.pow(ratio, (k + 1) / nBins);
    let count = 0;
    for (let i = 0; i < nAftershocks; i += 1) {
      const t = tDays[i];
      if (t >= e0 && (k === nBins - 1 ? t <= e1 + 1e-12 : t < e1)) {
        count += 1;
      }
    }
    const dtDays = e1 - e0;
    const tMidDays = Math.sqrt(e0 * e1);
    const ratePerDay = dtDays > 0 ? count / dtDays : 0;
    const fitRate = bestK / Math.pow(tMidDays + bestC, bestP);
    bins.push({ tMidDays, count, dtDays, ratePerDay, fitRate });
  }

  // Log-rate R^2 over non-empty bins
  const validLog = [];
  for (let i = 0; i < bins.length; i += 1) {
    if (bins[i].count > 0 && bins[i].ratePerDay > 0 && bins[i].fitRate > 0) {
      validLog.push({
        y: Math.log10(bins[i].ratePerDay),
        yHat: Math.log10(bins[i].fitRate),
      });
    }
  }

  let r2 = null;
  if (validLog.length >= 2) {
    let meanY = 0;
    for (let i = 0; i < validLog.length; i += 1) meanY += validLog[i].y;
    meanY /= validLog.length;
    let ssRes = 0;
    let ssTot = 0;
    for (let i = 0; i < validLog.length; i += 1) {
      const dRes = validLog[i].y - validLog[i].yHat;
      const dTot = validLog[i].y - meanY;
      ssRes += dRes * dRes;
      ssTot += dTot * dTot;
    }
    if (ssTot > 0) r2 = 1 - ssRes / ssTot;
  }

  return {
    valid: Number.isFinite(bestK) && bestK > 0 && bestC > 0 && bestP > 0,
    reason: null,
    mainshock,
    nAftershocks,
    spanDays,
    K: bestK,
    c: bestC,
    p: bestP,
    r2,
    bins,
  };
}

function createEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val !== null && val !== undefined) {
      el.setAttribute(key, String(val));
    }
  }
  return el;
}

function clearSvg(svgEl) {
  while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);
}

function renderEmptyState(svgEl, width, height, message, pal) {
  svgEl.appendChild(
    createEl('rect', {
      x: 12,
      y: 12,
      width: width - 24,
      height: height - 24,
      fill: 'none',
      stroke: pal.svgGrid,
      'stroke-width': 1,
      'stroke-dasharray': '4 3',
    }),
  );

  // Wrap message gently at ~44 characters per line
  const words = String(message || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length > 44 && current) {
      lines.push(current);
      current = w;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);

  const lineHeight = 14;
  const startY = height / 2 - ((lines.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lines.length; i += 1) {
    const t = createEl('text', {
      x: width / 2,
      y: startY + i * lineHeight,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 10,
      'text-anchor': 'middle',
      'dominant-baseline': 'middle',
    });
    t.textContent = lines[i];
    svgEl.appendChild(t);
  }
}

function niceTickStep(minVal, maxVal, targetCount = 4) {
  const span = maxVal - minVal;
  if (!(span > 0)) return 1;
  const raw = span / targetCount;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  if (norm <= 1) return mag;
  if (norm <= 2) return 2 * mag;
  if (norm <= 5) return 5 * mag;
  return 10 * mag;
}

/**
 * Render Gutenberg-Richter FMD plot into an SVG element using pure DOM APIs.
 *
 * @param {SVGElement} svgEl
 * @param {ReturnType<typeof computeGutenbergRichter>} gr
 * @param {{ svgGrid?: string, svgLabel?: string, crustal?: string, mega?: string, user?: string, slab?: string }} [palette]
 */
export function renderGrSvg(svgEl, gr, palette) {
  if (!svgEl || typeof document === 'undefined') return;
  const pal = mergePalette(palette);
  const W = 340;
  const H = 196;
  clearSvg(svgEl);
  svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svgEl.setAttribute('role', 'img');
  svgEl.setAttribute('aria-label', 'Grafik distribusi magnitudo-frekuensi Gutenberg-Richter');

  if (!gr || !gr.valid || !gr.bins || gr.bins.length === 0) {
    renderEmptyState(svgEl, W, H, gr?.reason || 'Sampel belum cukup (perlu ≥ 30 kejadian pada M ≥ Mc)', pal);
    return;
  }

  const ml = 38;
  const mr = 14;
  const mt = 24;
  const mb = 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;

  const mMin = Math.floor(gr.bins[0].m * 10) / 10;
  const mMax = Math.max(mMin + 0.5, Math.ceil(gr.bins[gr.bins.length - 1].m * 10) / 10);

  let maxCount = 1;
  for (const b of gr.bins) {
    if (b.cum > maxCount) maxCount = b.cum;
    if (b.inc > maxCount) maxCount = b.inc;
    if (b.fitCum && b.fitCum > maxCount) maxCount = b.fitCum;
  }
  const yLogMin = 0;
  const yLogMax = Math.max(1, Math.ceil(Math.log10(maxCount) + 0.15));

  const xOf = (m) => ml + ((m - mMin) / (mMax - mMin)) * pw;
  const yOf = (count) => {
    const lv = Math.max(yLogMin, Math.log10(Math.max(1, count)));
    return mt + ph - ((lv - yLogMin) / (yLogMax - yLogMin)) * ph;
  };

  // Horizontal log grid lines
  for (let p = 0; p <= yLogMax; p += 1) {
    const y = mt + ph - ((p - yLogMin) / (yLogMax - yLogMin)) * ph;
    svgEl.appendChild(createEl('line', { x1: ml, y1: y, x2: W - mr, y2: y, stroke: pal.svgGrid, 'stroke-width': 1 }));
    const lbl = createEl('text', {
      x: ml - 6,
      y,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 9,
      'text-anchor': 'end',
      'dominant-baseline': 'middle',
      'font-variant-numeric': 'tabular-nums',
    });
    lbl.textContent = p <= 3 ? String(Math.pow(10, p)) : `1e${p}`;
    svgEl.appendChild(lbl);
  }

  // Vertical magnitude ticks
  const stepX = niceTickStep(mMin, mMax, 5);
  const firstTick = Math.ceil(mMin / stepX) * stepX;
  for (let m = firstTick; m <= mMax + 1e-6; m += stepX) {
    const x = xOf(m);
    svgEl.appendChild(createEl('line', { x1: x, y1: mt, x2: x, y2: mt + ph, stroke: pal.svgGrid, 'stroke-width': 0.7 }));
    const lbl = createEl('text', {
      x,
      y: mt + ph + 13,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 9,
      'text-anchor': 'middle',
      'font-variant-numeric': 'tabular-nums',
    });
    lbl.textContent = m.toFixed(1);
    svgEl.appendChild(lbl);
  }

  // Axis frame
  svgEl.appendChild(createEl('rect', { x: ml, y: mt, width: pw, height: ph, fill: 'none', stroke: pal.svgGrid, 'stroke-width': 1 }));

  // Incremental count bars
  const barW = Math.max(2, Math.min(10, pw / Math.max(12, gr.bins.length * 1.45)));
  for (const b of gr.bins) {
    if (b.inc <= 0) continue;
    const x = xOf(b.m) - barW / 2;
    const y = yOf(b.inc);
    const barH = Math.max(1.5, mt + ph - y);
    svgEl.appendChild(
      createEl('rect', {
        x: x.toFixed(2),
        y: y.toFixed(2),
        width: barW.toFixed(2),
        height: barH.toFixed(2),
        fill: pal.slab,
        'fill-opacity': 0.35,
      }),
    );
  }

  // Vertical Mc dashed marker
  const mcX = xOf(gr.mc);
  if (mcX >= ml && mcX <= W - mr) {
    svgEl.appendChild(
      createEl('line', {
        x1: mcX.toFixed(2),
        y1: mt,
        x2: mcX.toFixed(2),
        y2: mt + ph,
        stroke: pal.user,
        'stroke-width': 1.2,
        'stroke-dasharray': '3 3',
      }),
    );
    const mcLbl = createEl('text', {
      x: Math.min(W - mr - 2, mcX + 3).toFixed(2),
      y: mt + 9,
      fill: pal.user,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 8.5,
      'text-anchor': mcX > W - mr - 42 ? 'end' : 'start',
    });
    mcLbl.textContent = `Mc ${gr.mc.toFixed(1)}`;
    svgEl.appendChild(mcLbl);
  }

  // Fitted Aki-Utsu line (from Mc to mMax)
  const fitY1 = mt + ph - ((Math.min(yLogMax, Math.max(yLogMin, gr.a - gr.b * gr.mc)) - yLogMin) / (yLogMax - yLogMin)) * ph;
  const endMag = Math.min(mMax, Math.max(gr.mc, gr.a / gr.b));
  const fitY2 = mt + ph - ((Math.min(yLogMax, Math.max(yLogMin, gr.a - gr.b * endMag)) - yLogMin) / (yLogMax - yLogMin)) * ph;
  svgEl.appendChild(
    createEl('line', {
      x1: xOf(gr.mc).toFixed(2),
      y1: fitY1.toFixed(2),
      x2: xOf(endMag).toFixed(2),
      y2: fitY2.toFixed(2),
      stroke: pal.mega,
      'stroke-width': 1.8,
    }),
  );

  // Cumulative empirical dots
  for (const b of gr.bins) {
    if (b.cum <= 0) continue;
    const isAbove = b.m >= gr.mc - 1e-9;
    svgEl.appendChild(
      createEl('circle', {
        cx: xOf(b.m).toFixed(2),
        cy: yOf(b.cum).toFixed(2),
        r: isAbove ? 2.4 : 1.7,
        fill: isAbove ? pal.crustal : 'none',
        stroke: pal.crustal,
        'stroke-width': 1,
        'fill-opacity': isAbove ? 0.92 : 0,
      }),
    );
  }

  // Axis titles
  const xTitle = createEl('text', {
    x: ml + pw / 2,
    y: H - 5,
    fill: pal.svgLabel,
    'font-family': 'IBM Plex Mono, ui-monospace, monospace',
    'font-size': 9,
    'text-anchor': 'middle',
  });
  xTitle.textContent = 'Magnitudo (M)';
  svgEl.appendChild(xTitle);

  const yTitle = createEl('text', {
    x: 10,
    y: mt + ph / 2,
    fill: pal.svgLabel,
    'font-family': 'IBM Plex Mono, ui-monospace, monospace',
    'font-size': 9,
    'text-anchor': 'middle',
    transform: `rotate(-90 10 ${mt + ph / 2})`,
  });
  yTitle.textContent = 'N (log10)';
  svgEl.appendChild(yTitle);

  // Compact top legend
  const items = [
    { label: 'Kumulatif', color: pal.crustal, kind: 'dot' },
    { label: 'Inkremental', color: pal.slab, kind: 'bar' },
    { label: `b=${gr.b.toFixed(2)}`, color: pal.mega, kind: 'line' },
  ];
  let lx = ml;
  for (const item of items) {
    if (item.kind === 'dot') {
      svgEl.appendChild(createEl('circle', { cx: lx + 4, cy: 11, r: 2.5, fill: item.color }));
    } else if (item.kind === 'bar') {
      svgEl.appendChild(createEl('rect', { x: lx, y: 7, width: 7, height: 7, fill: item.color, 'fill-opacity': 0.5 }));
    } else {
      svgEl.appendChild(createEl('line', { x1: lx, y1: 11, x2: lx + 9, y2: 11, stroke: item.color, 'stroke-width': 2 }));
    }
    const lt = createEl('text', {
      x: lx + 12,
      y: 11,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 8.5,
      'dominant-baseline': 'middle',
    });
    lt.textContent = item.label;
    svgEl.appendChild(lt);
    lx += item.label.length * 5.6 + 24;
  }

  // Silence unused lint warning if LN10 kept for reference
  void LN10;
}

/**
 * Render Omori-Utsu log-log aftershock decay plot into an SVG element using pure DOM APIs.
 *
 * @param {SVGElement} svgEl
 * @param {ReturnType<typeof computeOmoriUtsu>} omori
 * @param {{ svgGrid?: string, svgLabel?: string, crustal?: string, mega?: string, user?: string, slab?: string }} [palette]
 */
export function renderOmoriSvg(svgEl, omori, palette) {
  if (!svgEl || typeof document === 'undefined') return;
  const pal = mergePalette(palette);
  const W = 340;
  const H = 196;
  clearSvg(svgEl);
  svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svgEl.setAttribute('role', 'img');
  svgEl.setAttribute('aria-label', 'Grafik peluruhan gempa susulan Omori-Utsu');

  if (!omori || !omori.valid || !omori.bins || omori.bins.length === 0) {
    renderEmptyState(
      svgEl,
      W,
      H,
      omori?.reason || 'Gempa susulan belum cukup (perlu ≥ 25 kejadian pascagempa utama)',
      pal,
    );
    return;
  }

  const ml = 40;
  const mr = 14;
  const mt = 24;
  const mb = 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;

  let tMin = Infinity;
  let tMax = -Infinity;
  let rMin = Infinity;
  let rMax = -Infinity;

  for (const b of omori.bins) {
    if (b.tMidDays > 0) {
      if (b.tMidDays < tMin) tMin = b.tMidDays;
      if (b.tMidDays > tMax) tMax = b.tMidDays;
    }
    if (b.count > 0 && b.ratePerDay > 0) {
      if (b.ratePerDay < rMin) rMin = b.ratePerDay;
      if (b.ratePerDay > rMax) rMax = b.ratePerDay;
    }
    if (b.fitRate > 0) {
      if (b.fitRate < rMin) rMin = b.fitRate;
      if (b.fitRate > rMax) rMax = b.fitRate;
    }
  }

  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) {
    renderEmptyState(svgEl, W, H, 'Rentang waktu gempa susulan belum memadai', pal);
    return;
  }

  const xLogMin = Math.floor(Math.log10(tMin) * 2) / 2;
  const xLogMax = Math.ceil(Math.log10(tMax) * 2) / 2;
  const yLogMin = Math.floor(Math.log10(Math.max(1e-3, rMin)));
  const yLogMax = Math.ceil(Math.log10(Math.max(1, rMax)));

  const xOf = (t) => ml + ((Math.log10(t) - xLogMin) / Math.max(0.5, xLogMax - xLogMin)) * pw;
  const yOf = (r) => mt + ph - ((Math.log10(r) - yLogMin) / Math.max(0.5, yLogMax - yLogMin)) * ph;

  // Horizontal log grid lines
  for (let p = yLogMin; p <= yLogMax; p += 1) {
    const y = mt + ph - ((p - yLogMin) / Math.max(0.5, yLogMax - yLogMin)) * ph;
    svgEl.appendChild(createEl('line', { x1: ml, y1: y, x2: W - mr, y2: y, stroke: pal.svgGrid, 'stroke-width': 1 }));
    const lbl = createEl('text', {
      x: ml - 6,
      y,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 9,
      'text-anchor': 'end',
      'dominant-baseline': 'middle',
      'font-variant-numeric': 'tabular-nums',
    });
    lbl.textContent = p >= -2 && p <= 3 ? String(roundTo(Math.pow(10, p), 2)) : `1e${p}`;
    svgEl.appendChild(lbl);
  }

  // Vertical log grid lines (decades)
  for (let p = Math.ceil(xLogMin); p <= Math.floor(xLogMax); p += 1) {
    const x = ml + ((p - xLogMin) / Math.max(0.5, xLogMax - xLogMin)) * pw;
    svgEl.appendChild(createEl('line', { x1: x, y1: mt, x2: x, y2: mt + ph, stroke: pal.svgGrid, 'stroke-width': 0.8 }));
    const lbl = createEl('text', {
      x,
      y: mt + ph + 13,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 9,
      'text-anchor': 'middle',
      'font-variant-numeric': 'tabular-nums',
    });
    lbl.textContent = p >= -2 && p <= 2 ? `${roundTo(Math.pow(10, p), 2)}h` : `1e${p}h`;
    svgEl.appendChild(lbl);
  }

  // Axis frame
  svgEl.appendChild(createEl('rect', { x: ml, y: mt, width: pw, height: ph, fill: 'none', stroke: pal.svgGrid, 'stroke-width': 1 }));

  // Optional marker for c offset time
  if (omori.c > 0 && Math.log10(omori.c) >= xLogMin && Math.log10(omori.c) <= xLogMax) {
    const cx = xOf(omori.c);
    svgEl.appendChild(
      createEl('line', {
        x1: cx.toFixed(2),
        y1: mt,
        x2: cx.toFixed(2),
        y2: mt + ph,
        stroke: pal.user,
        'stroke-width': 1,
        'stroke-dasharray': '3 3',
      }),
    );
    const cLbl = createEl('text', {
      x: Math.min(W - mr - 2, cx + 3).toFixed(2),
      y: mt + 9,
      fill: pal.user,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 8.5,
      'text-anchor': cx > W - mr - 46 ? 'end' : 'start',
    });
    cLbl.textContent = `c=${omori.c.toFixed(3)}h`;
    svgEl.appendChild(cLbl);
  }

  // Smooth Omori-Utsu fitted curve
  const segs = [];
  const curveSteps = 44;
  for (let i = 0; i <= curveSteps; i += 1) {
    const lt = xLogMin + (i / curveSteps) * (xLogMax - xLogMin);
    const t = Math.pow(10, lt);
    const rate = omori.K / Math.pow(t + omori.c, omori.p);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const x = xOf(t);
    const y = Math.min(mt + ph, Math.max(mt, yOf(rate)));
    segs.push(`${segs.length === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  if (segs.length >= 2) {
    svgEl.appendChild(
      createEl('path', {
        d: segs.join(' '),
        fill: 'none',
        stroke: pal.mega,
        'stroke-width': 1.8,
      }),
    );
  }

  // Empirical binned rates
  for (const b of omori.bins) {
    if (b.count <= 0 || b.ratePerDay <= 0) continue;
    svgEl.appendChild(
      createEl('circle', {
        cx: xOf(b.tMidDays).toFixed(2),
        cy: Math.min(mt + ph, Math.max(mt, yOf(b.ratePerDay))).toFixed(2),
        r: 2.8,
        fill: pal.crustal,
        'fill-opacity': 0.92,
      }),
    );
  }

  // Axis titles
  const xTitle = createEl('text', {
    x: ml + pw / 2,
    y: H - 5,
    fill: pal.svgLabel,
    'font-family': 'IBM Plex Mono, ui-monospace, monospace',
    'font-size': 9,
    'text-anchor': 'middle',
  });
  xTitle.textContent = 'Hari pascagempa utama (log10)';
  svgEl.appendChild(xTitle);

  const yTitle = createEl('text', {
    x: 10,
    y: mt + ph / 2,
    fill: pal.svgLabel,
    'font-family': 'IBM Plex Mono, ui-monospace, monospace',
    'font-size': 9,
    'text-anchor': 'middle',
    transform: `rotate(-90 10 ${mt + ph / 2})`,
  });
  yTitle.textContent = 'Laju / hari';
  svgEl.appendChild(yTitle);

  // Compact top legend
  const items = [
    { label: 'Laju aktual', color: pal.crustal, kind: 'dot' },
    { label: `p=${omori.p.toFixed(2)}`, color: pal.mega, kind: 'line' },
  ];
  let lx = ml;
  for (const item of items) {
    if (item.kind === 'dot') {
      svgEl.appendChild(createEl('circle', { cx: lx + 4, cy: 11, r: 2.6, fill: item.color }));
    } else {
      svgEl.appendChild(createEl('line', { x1: lx, y1: 11, x2: lx + 9, y2: 11, stroke: item.color, 'stroke-width': 2 }));
    }
    const lt = createEl('text', {
      x: lx + 12,
      y: 11,
      fill: pal.svgLabel,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-size': 8.5,
      'dominant-baseline': 'middle',
    });
    lt.textContent = item.label;
    svgEl.appendChild(lt);
    lx += item.label.length * 5.8 + 24;
  }
}
