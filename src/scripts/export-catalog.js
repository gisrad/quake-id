/**
 * Pure browser/Node-compatible seismic catalog export helpers (ESM, no DOM needed for CSV/GeoJSON).
 */

const CSV_HEADER = [
  'event_id',
  'origin_time_utc',
  'lat',
  'lon',
  'depth_km',
  'mag',
  'mag_type',
  'source',
  'region',
  'regime_est',
  'felt_bmkg',
  'max_mmi',
  'mt_strike1',
  'mt_dip1',
  'mt_rake1'
].join(',');

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function formatUtcIso(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  let date;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = Math.abs(raw) < 1e12 ? raw * 1000 : raw;
    date = new Date(ms);
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      const ms = Math.abs(num) < 1e12 ? num * 1000 : num;
      date = new Date(ms);
    } else {
      date = new Date(trimmed);
    }
  } else if (raw instanceof Date) {
    date = raw;
  } else {
    return '';
  }

  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function normalizeEvent(ev = {}) {
  const np1 = ev?.mt?.np1 ?? null;
  const feltRaw = ev.felt_bmkg ?? ev.felt;
  let feltBmkg = null;
  if (feltRaw !== null && feltRaw !== undefined && feltRaw !== '') {
    feltBmkg = feltRaw;
  }

  return {
    event_id: ev.event_id ?? ev.id ?? '',
    origin_time_utc: formatUtcIso(ev.origin_time_utc ?? ev.ts ?? ev.time),
    lat: toFiniteNumber(ev.lat ?? ev.latitude),
    lon: toFiniteNumber(ev.lon ?? ev.lng ?? ev.longitude),
    depth_km: toFiniteNumber(ev.depth_km ?? ev.depth),
    mag: toFiniteNumber(ev.mag ?? ev.magnitude),
    mag_type: ev.mag_type ?? ev.magType ?? null,
    source: ev.source ?? ev.src ?? null,
    region: ev.region ?? ev.place ?? null,
    regime_est: ev.regime_est ?? ev.regime ?? null,
    felt_bmkg: feltBmkg,
    max_mmi: ev.max_mmi ?? ev.mmi ?? null,
    pager: ev.pager ?? null,
    mt: ev.mt ?? null,
    mt_strike1: toFiniteNumber(np1?.strike ?? ev.mt_strike1),
    mt_dip1: toFiniteNumber(np1?.dip ?? ev.mt_dip1),
    mt_rake1: toFiniteNumber(np1?.rake ?? ev.mt_rake1)
  };
}

/**
 * Convert an array of seismic events to RFC 4180 CSV with UTC ISO-8601 timestamps.
 * @param {Array<object>} events
 * @returns {string}
 */
export function toSeismoCsv(events) {
  const rows = [CSV_HEADER];
  if (!Array.isArray(events)) return rows.join('\n');

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const n = normalizeEvent(ev);
    rows.push(
      [
        n.event_id,
        n.origin_time_utc,
        n.lat,
        n.lon,
        n.depth_km,
        n.mag,
        n.mag_type,
        n.source,
        n.region,
        n.regime_est,
        n.felt_bmkg,
        n.max_mmi,
        n.mt_strike1,
        n.mt_dip1,
        n.mt_rake1
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  return rows.join('\n');
}

/**
 * Convert an array of seismic events to an RFC 7946 GeoJSON FeatureCollection.
 * @param {Array<object>} events
 * @returns {{ type: 'FeatureCollection', features: Array<object> }}
 */
export function toSeismoGeoJson(events) {
  const features = [];
  if (Array.isArray(events)) {
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      const n = normalizeEvent(ev);
      if (n.lon === null || n.lat === null) continue;

      const feature = {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [n.lon, n.lat, n.depth_km ?? 0]
        },
        properties: {
          event_id: n.event_id,
          origin_time_utc: n.origin_time_utc,
          mag: n.mag,
          mag_type: n.mag_type,
          depth_km: n.depth_km,
          source: n.source,
          region: n.region,
          regime_est: n.regime_est,
          felt_bmkg: n.felt_bmkg,
          max_mmi: n.max_mmi,
          pager: n.pager,
          mt: n.mt
        }
      };

      if (n.event_id !== '') {
        feature.id = n.event_id;
      }

      features.push(feature);
    }
  }

  return {
    type: 'FeatureCollection',
    features
  };
}

/**
 * Safe browser helper to trigger a file download from text/Blob content.
 * @param {string} filename
 * @param {string|Blob|ArrayBuffer|Uint8Array} content
 * @param {string} [mimeType='application/octet-stream']
 * @returns {boolean}
 */
export function downloadBlob(filename, content, mimeType = 'application/octet-stream') {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
    return false;
  }

  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';

  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
  return true;
}
