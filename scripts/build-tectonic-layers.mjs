#!/usr/bin/env node
/**
 * Build clipped, simplified Indonesia / SE Asia tectonic GeoJSON layers
 * from official upstream GEM Global Active Faults Database (GAF-DB) and
 * Peter Bird (PB2002) plate boundary dataset.
 *
 * Outputs:
 *   apps/quake/public/data/gem-faults-id.geojson
 *   apps/quake/public/data/pb2002-id.geojson
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../public/data');

const GEM_URL =
  'https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/master/geojson/gem_active_faults.geojson';
const PB2002_URL =
  'https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_boundaries.json';

// [minLon, minLat, maxLon, maxLat]
const TARGET_BBOX = [90.0, -15.0, 145.0, 10.0];
const CLIP_BBOX = [88.0, -17.0, 147.0, 12.0];
const TOLERANCES = [0.015, 0.0175, 0.02];
const MAX_COMBINED_BYTES = 450 * 1024; // strictly < 450 KB (also check < 450000)

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function bboxIntersects(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function computeCoordsBbox(coords, out = [Infinity, Infinity, -Infinity, -Infinity]) {
  if (!Array.isArray(coords) || coords.length === 0) return out;
  if (typeof coords[0] === 'number') {
    const x = coords[0];
    const y = coords[1];
    if (x < out[0]) out[0] = x;
    if (y < out[1]) out[1] = y;
    if (x > out[2]) out[2] = x;
    if (y > out[3]) out[3] = y;
    return out;
  }
  for (const item of coords) {
    computeCoordsBbox(item, out);
  }
  return out;
}

/**
 * Liang-Barsky line segment clipping to axis-aligned bbox.
 * Returns [[x0, y0], [x1, y1]] or null if outside.
 */
function clipSegment(p0, p1, bbox) {
  const [xmin, ymin, xmax, ymax] = bbox;
  const x0 = p0[0];
  const y0 = p0[1];
  const dx = p1[0] - x0;
  const dy = p1[1] - y0;

  let t0 = 0;
  let t1 = 1;

  const checks = [
    [-dx, x0 - xmin],
    [dx, xmax - x0],
    [-dy, y0 - ymin],
    [dy, ymax - y0]
  ];

  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  return [
    [x0 + t0 * dx, y0 + t0 * dy],
    [x0 + t1 * dx, y0 + t1 * dy]
  ];
}

function samePoint(a, b) {
  return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
}

function clipPolyline(points, bbox) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const parts = [];
  let current = null;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (
      !Array.isArray(a) ||
      !Array.isArray(b) ||
      !Number.isFinite(a[0]) ||
      !Number.isFinite(a[1]) ||
      !Number.isFinite(b[0]) ||
      !Number.isFinite(b[1])
    ) {
      if (current && current.length >= 2) parts.push(current);
      current = null;
      continue;
    }

    const clipped = clipSegment(a, b, bbox);
    if (!clipped) {
      if (current && current.length >= 2) parts.push(current);
      current = null;
      continue;
    }

    const [c0, c1] = clipped;
    if (samePoint(c0, c1)) continue;

    if (!current) {
      current = [c0, c1];
    } else if (samePoint(current[current.length - 1], c0)) {
      current.push(c1);
    } else {
      if (current.length >= 2) parts.push(current);
      current = [c0, c1];
    }
  }

  if (current && current.length >= 2) parts.push(current);
  return parts;
}

function perpendicularDistanceSq(pt, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = pt[0] - a[0];
    const ey = pt[1] - a[1];
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq));
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  const ex = pt[0] - px;
  const ey = pt[1] - py;
  return ex * ex + ey * ey;
}

/**
 * Iterative Douglas-Peucker simplification to avoid deep call stacks.
 */
function douglasPeucker(points, tolerance) {
  if (points.length <= 2) return points;
  const tolSq = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    let maxDistSq = -1;
    let index = -1;
    const a = points[start];
    const b = points[end];

    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistanceSq(points[i], a, b);
      if (d > maxDistSq) {
        maxDistSq = d;
        index = i;
      }
    }

    if (maxDistSq > tolSq && index !== -1) {
      keep[index] = 1;
      if (index - start > 1) stack.push([start, index]);
      if (end - index > 1) stack.push([index, end]);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

function finalizeLine(points) {
  const out = [];
  for (const pt of points) {
    const r = [round4(pt[0]), round4(pt[1])];
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== r[0] || prev[1] !== r[1]) {
      out.push(r);
    }
  }
  return out.length >= 2 ? out : null;
}

function clipAndSimplifyGeometry(geometry, tolerance) {
  if (!geometry || !geometry.type || !geometry.coordinates) return null;

  const rawLines = [];
  if (geometry.type === 'LineString') {
    rawLines.push(geometry.coordinates);
  } else if (geometry.type === 'MultiLineString') {
    for (const line of geometry.coordinates) {
      rawLines.push(line);
    }
  } else {
    return null;
  }

  const bbox = computeCoordsBbox(geometry.coordinates);
  if (!bboxIntersects(bbox, TARGET_BBOX)) return null;

  const clippedParts = [];
  for (const line of rawLines) {
    const parts = clipPolyline(line, CLIP_BBOX);
    for (const part of parts) {
      const simplified = douglasPeucker(part, tolerance);
      const finalized = finalizeLine(simplified);
      if (finalized) clippedParts.push(finalized);
    }
  }

  if (clippedParts.length === 0) return null;

  // Confirm clipped output still intersects the target bbox (prevents false positives
  // where a diagonal feature bbox crossed TARGET_BBOX without any actual segment inside).
  const clippedBbox = computeCoordsBbox(clippedParts);
  if (!bboxIntersects(clippedBbox, TARGET_BBOX)) return null;

  if (clippedParts.length === 1) {
    return { type: 'LineString', coordinates: clippedParts[0] };
  }
  return { type: 'MultiLineString', coordinates: clippedParts };
}

function cleanStr(val) {
  if (val == null) return null;
  const s = String(val).replace(/\s+/g, ' ').trim();
  return s.length > 0 && s.toLowerCase() !== 'null' ? s : null;
}

function normalizeSlipType(raw) {
  const s = cleanStr(raw);
  if (!s) return null;
  const map = {
    'dextral': 'Dextral (Right-lateral)',
    'sinistral': 'Sinistral (Left-lateral)',
    'reverse': 'Reverse / Thrust',
    'thrust': 'Reverse / Thrust',
    'normal': 'Normal',
    'subduction': 'Subduction',
    'subduction_thrust': 'Subduction Thrust',
    'dextral-reverse': 'Dextral-Reverse',
    'dextral-normal': 'Dextral-Normal',
    'sinistral-reverse': 'Sinistral-Reverse',
    'sinistral-normal': 'Sinistral-Normal',
    'normal-dextral': 'Normal-Dextral',
    'normal-sinistral': 'Normal-Sinistral',
    'reverse-dextral': 'Reverse-Dextral',
    'reverse-sinistral': 'Reverse-Sinistral',
    'anticline': 'Anticline',
    'syncline': 'Syncline',
    'spreading_ridge': 'Spreading Ridge',
    'strike_slip': 'Strike-Slip',
    'strike-slip': 'Strike-Slip'
  };
  const key = s.toLowerCase().replace(/_/g, '-');
  if (map[s.toLowerCase()]) return map[s.toLowerCase()];
  if (map[key]) return map[key];
  return s
    .replace(/_/g, ' ')
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function extractGemProps(raw = {}) {
  const props = {};
  const name = cleanStr(raw.name ?? raw.fault_name ?? raw.Name);
  const slipType = normalizeSlipType(raw.slip_type);
  const netSlipRate = cleanStr(raw.net_slip_rate);
  const dipDir = cleanStr(raw.dip_dir);
  const catalog = cleanStr(raw.catalog_name ?? raw.catalog);

  if (name) props.name = name;
  if (slipType) props.slip_type = slipType;
  if (netSlipRate) props.net_slip_rate = netSlipRate;
  if (dipDir) props.dip_dir = dipDir;
  if (catalog) props.catalog = catalog;
  return props;
}

function extractPb2002Props(raw = {}) {
  const props = {};
  const name = cleanStr(raw.Name) ?? cleanStr(raw.name);
  const kind = cleanStr(raw.Type) ?? cleanStr(raw.LAYER) ?? cleanStr(raw.kind);
  if (name) props.name = name;
  if (kind) props.kind = kind;
  return props;
}

function buildLayer(sourceGeoJson, propExtractor, tolerance) {
  const features = [];
  for (const feat of sourceGeoJson.features ?? []) {
    const geom = clipAndSimplifyGeometry(feat.geometry, tolerance);
    if (!geom) continue;
    features.push({
      type: 'Feature',
      properties: propExtractor(feat.properties),
      geometry: geom
    });
  }
  return {
    type: 'FeatureCollection',
    features
  };
}

async function fetchJson(url, label) {
  console.log(`Fetching ${label}: ${url}`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'quake-transbulent-id-builder/1.0' },
    signal: AbortSignal.timeout(60000)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${label} from ${url}`);
  }
  return res.json();
}

async function main() {
  const [gemRaw, pbRaw] = await Promise.all([
    fetchJson(GEM_URL, 'GEM GAF-DB'),
    fetchJson(PB2002_URL, 'PB2002 boundaries')
  ]);

  let chosen = null;
  for (const tol of TOLERANCES) {
    const gemFc = buildLayer(gemRaw, extractGemProps, tol);
    const pbFc = buildLayer(pbRaw, extractPb2002Props, tol);
    const gemJson = JSON.stringify(gemFc);
    const pbJson = JSON.stringify(pbFc);
    const gemBytes = Buffer.byteLength(gemJson, 'utf8');
    const pbBytes = Buffer.byteLength(pbJson, 'utf8');
    const totalBytes = gemBytes + pbBytes;

    console.log(
      `tol=${tol} deg -> GEM: ${gemFc.features.length} features (${gemBytes} B), ` +
        `PB2002: ${pbFc.features.length} features (${pbBytes} B), combined: ${totalBytes} B`
    );

    chosen = { tol, gemFc, pbFc, gemJson, pbJson, gemBytes, pbBytes, totalBytes };
    if (totalBytes < MAX_COMBINED_BYTES && totalBytes < 450000) {
      break;
    }
  }

  if (!chosen || chosen.totalBytes >= MAX_COMBINED_BYTES || chosen.totalBytes >= 450000) {
    throw new Error(
      `Combined GeoJSON size (${chosen?.totalBytes ?? 'unknown'} B) exceeds 450 KB limit even at tol=${TOLERANCES[TOLERANCES.length - 1]} deg.`
    );
  }

  if (chosen.gemFc.features.length <= 50) {
    throw new Error(`Expected > 50 GEM fault features, got ${chosen.gemFc.features.length}`);
  }
  if (chosen.pbFc.features.length <= 10) {
    throw new Error(`Expected > 10 PB2002 boundary features, got ${chosen.pbFc.features.length}`);
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const gemPath = path.join(OUT_DIR, 'gem-faults-id.geojson');
  const pbPath = path.join(OUT_DIR, 'pb2002-id.geojson');
  writeFileSync(gemPath, chosen.gemJson, 'utf8');
  writeFileSync(pbPath, chosen.pbJson, 'utf8');

  console.log(`Wrote ${gemPath} (${chosen.gemBytes} B, ${chosen.gemFc.features.length} features)`);
  console.log(`Wrote ${pbPath} (${chosen.pbBytes} B, ${chosen.pbFc.features.length} features)`);
  console.log(`Combined raw size: ${chosen.totalBytes} B (${(chosen.totalBytes / 1024).toFixed(1)} KB) at tol=${chosen.tol} deg`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
