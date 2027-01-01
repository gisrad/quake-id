/**
 * EMSC SeismicPortal real-time WebSocket stream client (pure ESM, zero dependencies).
 * Gracefully degrades in non-browser environments, hidden tabs, or offline networks.
 */

const EMSC_WS_URL = 'wss://www.seismicportal.eu/standing_order/websocket';
const MIN_BACKOFF_MS = 5000;
const MAX_BACKOFF_MS = 60000;

function isInsideBbox(lon, lat, bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat;
}

function parseTimestampSec(rawTime) {
  if (typeof rawTime === 'number' && Number.isFinite(rawTime)) {
    return rawTime > 1e11 ? rawTime / 1000 : rawTime;
  }
  if (typeof rawTime === 'string' && rawTime) {
    const ms = Date.parse(rawTime);
    if (Number.isFinite(ms)) return ms / 1000;
  }
  return null;
}

/**
 * Create a managed WebSocket connection to EMSC real-time feed.
 *
 * @param {{
 *   bbox?: [number, number, number, number],
 *   onEvent?: (ev: object) => void,
 *   onStatus?: (status: 'offline' | 'connecting' | 'live' | 'paused') => void,
 * }} opts
 */
export function createEmscStream({ bbox, onEvent, onStatus } = {}) {
  let ws = null;
  let started = false;
  let pausedByVisibility = false;
  let reconnectTimer = null;
  let backoffMs = MIN_BACKOFF_MS;
  let currentStatus = 'offline';
  let visibilityBound = false;

  function setStatus(next) {
    if (currentStatus === next) return;
    currentStatus = next;
    try {
      if (typeof onStatus === 'function') onStatus(next);
    } catch {
      // Never propagate UI callback errors from stream lifecycle
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function closeSocket() {
    if (!ws) return;
    const sock = ws;
    ws = null;
    sock.onopen = null;
    sock.onmessage = null;
    sock.onerror = null;
    sock.onclose = null;
    try {
      if (sock.readyState === 0 || sock.readyState === 1) {
        sock.close();
      }
    } catch {
      // Ignore close errors
    }
  }

  function scheduleReconnect() {
    if (!started || pausedByVisibility || reconnectTimer !== null) return;
    const wait = backoffMs;
    backoffMs = Math.min(MAX_BACKOFF_MS, Math.round(backoffMs * 2));
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, wait);
  }

  function handleMessage(raw) {
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    if (!payload || typeof payload !== 'object') return;
    const data = payload.data;
    const props = data && data.properties;
    if (!props || typeof props !== 'object') return;

    const lat = Number(props.lat);
    const lon = Number(props.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (!isInsideBbox(lon, lat, bbox)) return;

    const ts = parseTimestampSec(props.time);
    const depth = Number(props.depth);
    const mag = Number(props.mag);
    if (!Number.isFinite(ts) || !Number.isFinite(mag)) return;

    const event = {
      id: props.unid || data.id || null,
      ts,
      lat,
      lon,
      depth: Number.isFinite(depth) ? depth : null,
      mag,
      magType: props.magtype || null,
      place: props.flynn_region || '',
      src: 'EMSC-RT',
      action: payload.action || 'create',
    };

    try {
      if (typeof onEvent === 'function') onEvent(event);
    } catch {
      // Keep stream alive if consumer throws
    }
  }

  function connect() {
    if (!started || pausedByVisibility) return;
    if (typeof WebSocket === 'undefined') {
      setStatus('offline');
      return;
    }

    clearReconnectTimer();
    closeSocket();
    setStatus('connecting');

    try {
      const sock = new WebSocket(EMSC_WS_URL);
      ws = sock;

      sock.onopen = () => {
        if (ws !== sock) return;
        backoffMs = MIN_BACKOFF_MS;
        setStatus('live');
      };

      sock.onmessage = (evt) => {
        if (ws !== sock) return;
        handleMessage(evt?.data);
      };

      sock.onerror = () => {
        // Error is followed by onclose in standard WebSocket lifecycle
      };

      sock.onclose = () => {
        if (ws !== sock) return;
        ws = null;
        if (!started) {
          setStatus('offline');
          return;
        }
        if (pausedByVisibility) {
          setStatus('paused');
          return;
        }
        setStatus('offline');
        scheduleReconnect();
      };
    } catch {
      ws = null;
      setStatus('offline');
      scheduleReconnect();
    }
  }

  function onVisibilityChange() {
    if (!started || typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      pausedByVisibility = true;
      clearReconnectTimer();
      closeSocket();
      setStatus('paused');
    } else {
      pausedByVisibility = false;
      connect();
    }
  }

  function bindVisibility() {
    if (visibilityBound || typeof document === 'undefined' || !document.addEventListener) return;
    document.addEventListener('visibilitychange', onVisibilityChange);
    visibilityBound = true;
  }

  function unbindVisibility() {
    if (!visibilityBound || typeof document === 'undefined' || !document.removeEventListener) return;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    visibilityBound = false;
  }

  function start() {
    if (started) return;
    started = true;
    backoffMs = MIN_BACKOFF_MS;
    bindVisibility();

    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      pausedByVisibility = true;
      setStatus('paused');
      return;
    }

    pausedByVisibility = false;
    connect();
  }

  function stop() {
    started = false;
    pausedByVisibility = false;
    clearReconnectTimer();
    closeSocket();
    unbindVisibility();
    setStatus('offline');
  }

  return {
    start,
    stop,
  };
}
