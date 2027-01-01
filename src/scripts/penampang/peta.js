// Peta kecil di canvas (Mercator), tanpa ubin dari luar, jadi halaman ini tetap jalan bila WebGL atau basemap gagal.
import { warna, sampel, buatGaris } from './inti.js';
import { jari } from './gambar.js';
const RAD = Math.PI / 180, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD, iy = (y) => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD;
const BATAS = [92, -14, 143, 9];

export function buatPeta(kanvas, { pantai, topo, palung, slabs, katalog: k, diGaris, diKetuk, tema = 'dark' }) {
  const g = kanvas.getContext('2d'), dasar = document.createElement('canvas'), gd = dasar.getContext('2d');
  let W = 300, H = 300, dpr = 1, v = { x: 117, y: my(-2), s: 6 }, vd = null, st = null, jadwal = 0, kotor = true, taruh = null;
  let modeTema = tema === 'light' ? 'light' : 'dark';
  const px = (lon, lat) => [(lon - v.x) * v.s + W / 2, H / 2 - (my(lat) - v.y) * v.s];
  const ll = (x, y) => [(x - W / 2) / v.s + v.x, iy((H / 2 - y) / v.s + v.y)];

  // Relief laut dan darat langsung di Mercator, 512px agar hemat CPU & RAM
  const raster = document.createElement('canvas'), y0 = my(BATAS[1]), y1 = my(BATAS[3]);
  raster.width = 512; raster.height = Math.round((512 * (y1 - y0)) / (BATAS[2] - BATAS[0]));
  const stopsGelap = [[-8000, 14, 18, 22], [-5500, 18, 24, 31], [-3000, 23, 33, 44], [-200, 31, 47, 62], [0, 38, 58, 76]];
  const stopsTerang = [[-8000, 125, 159, 181], [-5500, 144, 174, 194], [-3000, 166, 192, 209], [-200, 190, 211, 224], [0, 207, 224, 235]];
  function renderRaster(mode) {
    const c = raster.getContext('2d'), im = c.createImageData(raster.width, raster.height);
    const LAUT = mode === 'light' ? stopsTerang : stopsGelap;
    for (let j = 0; j < raster.height; j++) { const lat = iy(y1 - ((j + 0.5) / raster.height) * (y1 - y0));
      for (let i = 0; i < raster.width; i++) { const lon = BATAS[0] + ((i + 0.5) / raster.width) * (BATAS[2] - BATAS[0]), m = Math.max(-8000, Math.min(0, sampel(topo, lon, lat)));
        let q = 1; while (q < LAUT.length - 1 && m > LAUT[q][0]) q++; const a = LAUT[q - 1], b = LAUT[q], t = (m - a[0]) / (b[0] - a[0]), o = 4 * (j * raster.width + i);
        for (let z = 0; z < 3; z++) im.data[o + z] = a[z + 1] + (b[z + 1] - a[z + 1]) * t; im.data[o + 3] = 255; } }
    c.putImageData(im, 0, 0);
  }
  renderRaster(modeTema);

  // Kontur kedalaman lempeng (marching squares)
  const kontur = []; for (const s of slabs) for (const lv of [50, 100, 200, 300, 400, 500, 600]) { const G = s.dep, L = 2, ruas = [];
    for (let j = 0; j + L < G.ny; j += L) for (let i = 0; i + L < G.nx; i += L) {
      const q = [[i, j], [i + L, j], [i + L, j + L], [i, j + L]], z = q.map(([a, b]) => G.z[b * G.nx + a]); if (!z.every(Number.isFinite)) continue;
      const p = []; for (let e = 0; e < 4; e++) { const f = (e + 1) % 4; if (z[e] < lv !== z[f] < lv) { const t = (lv - z[e]) / (z[f] - z[e]); p.push([G.lon0 + (q[e][0] + t * (q[f][0] - q[e][0])) * G.d, G.lat0 + (q[e][1] + t * (q[f][1] - q[e][1])) * G.d]); } }
      for (let e = 0; e + 1 < p.length; e += 2) ruas.push(p[e], p[e + 1]); }
    if (ruas.length) kontur.push({ lv, ruas }); }

  function gambarDasar() {
    const terang = modeTema === 'light';
    dasar.width = W * dpr; dasar.height = H * dpr; gd.setTransform(dpr, 0, 0, dpr, 0, 0); vd = { ...v };
    gd.fillStyle = terang ? '#e8eef2' : '#141413'; gd.fillRect(0, 0, W, H);
    const [a, b] = px(BATAS[0], BATAS[3]), [c, d] = px(BATAS[2], BATAS[1]); gd.imageSmoothingQuality = 'high'; gd.drawImage(raster, a, b, c - a, d - b);
    gd.beginPath(); for (const r of pantai) { r.forEach((p, i) => { const [x, y] = px(p[0], p[1]); gd[i ? 'lineTo' : 'moveTo'](x, y); }); gd.closePath(); }
    gd.fillStyle = terang ? '#f4ece2' : '#2a2926'; gd.fill('evenodd'); gd.strokeStyle = terang ? '#8f857a' : '#6f6b63'; gd.lineWidth = 0.8; gd.stroke();
    for (const t of kontur) { gd.strokeStyle = warna(t.lv); gd.globalAlpha = terang ? 0.62 : 0.5; gd.lineWidth = 1; gd.beginPath(); for (let i = 0; i < t.ruas.length; i += 2) { gd.moveTo(...px(...t.ruas[i])); gd.lineTo(...px(...t.ruas[i + 1])); } gd.stroke(); }
    gd.globalAlpha = terang ? 0.6 : 0.5; const u = v.s > 22 ? 2.2 : 1.4;
    if (st) for (let i = 0; i < k.n; i++) { if (k.m[i] < st.mmin || k.t[i] < st.t0 || k.t[i] >= st.t1) continue; const x = (k.lon[i] - v.x) * v.s + W / 2; if (x < 0 || x > W) continue; const y = H / 2 - (my(k.lat[i]) - v.y) * v.s; if (y < 0 || y > H) continue; gd.fillStyle = warnaCepat(k.z[i]); gd.fillRect(x - u / 2, y - u / 2, u, u); }
    gd.globalAlpha = 1; gd.strokeStyle = terang ? '#b45309' : '#f4d06f'; gd.lineWidth = 1.8; gd.setLineDash([8, 5]); for (const p of palung) { gd.beginPath(); p.titik.forEach((q, i) => gd[i ? 'lineTo' : 'moveTo'](...px(...q))); gd.stroke(); } gd.setLineDash([]);
  }
  const tabel = Array.from({ length: 71 }, (_, i) => warna(i * 10)), warnaCepat = (z) => tabel[Math.max(0, Math.min(70, Math.round(z / 10)))];

  function gambar() {
    jadwal = 0; if (kotor) { gambarDasar(); kotor = false; }
    const terang = modeTema === 'light';
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = terang ? '#e8eef2' : '#141413'; g.fillRect(0, 0, W, H);
    const s = v.s / vd.s, dx = (vd.x - v.x) * v.s + (W / 2) * (1 - s), dy = -(vd.y - v.y) * v.s + (H / 2) * (1 - s); g.drawImage(dasar, dx, dy, W * s, H * s);
    if (!st) return; const { garis } = st, N = 24, tepi = [];
    for (let i = 0; i <= N; i++) tepi.push(px(...garis.posisi((garis.panjang * i) / N, st.lebar))); for (let i = N; i >= 0; i--) tepi.push(px(...garis.posisi((garis.panjang * i) / N, -st.lebar)));
    g.beginPath(); tepi.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.closePath();
    g.fillStyle = terang ? 'rgba(11,74,62,.11)' : 'rgba(90,219,181,.11)'; g.fill();
    g.strokeStyle = terang ? 'rgba(11,74,62,.7)' : 'rgba(90,219,181,.7)'; g.lineWidth = 1; g.stroke();
    g.lineWidth = 0.6; g.strokeStyle = terang ? 'rgba(18,18,18,.55)' : 'rgba(10,10,9,.75)'; const f = Math.min(1, 0.5 + v.s / 90);
    for (const e of st.gempa) { const [x, y] = px(k.lon[e.i], k.lat[e.i]); if (x < -9 || y < -9 || x > W + 9 || y > H + 9) continue; g.beginPath(); g.arc(x, y, jari(k.m[e.i]) * f, 0, 7); g.fillStyle = warnaCepat(k.z[e.i]); g.fill(); g.stroke(); }
    if (st.liveGempa?.length) {
      const liveStroke = terang ? '#0b4a3e' : '#5adbb5';
      const liveBg = terang ? '#ffffff' : '#141413';
      for (const e of st.liveGempa) {
        const [x, y] = px(e.ev.lon, e.ev.lat);
        if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
        const r = Math.max(3.5, jari(e.ev.mag) * f + 1.2);
        g.beginPath(); g.moveTo(x, y - r - 1.2); g.lineTo(x + r + 1.2, y); g.lineTo(x, y + r + 1.2); g.lineTo(x - r - 1.2, y); g.closePath();
        g.fillStyle = liveBg; g.fill(); g.lineWidth = 1.6; g.strokeStyle = liveStroke; g.stroke();
        g.beginPath(); g.moveTo(x, y - r + 0.8); g.lineTo(x + r - 0.8, y); g.lineTo(x, y + r - 0.8); g.lineTo(x - r + 0.8, y); g.closePath();
        g.fillStyle = warnaCepat(e.ev.depth); g.fill();
      }
    }
    g.beginPath(); for (let i = 0; i <= N; i++) g[i ? 'lineTo' : 'moveTo'](...px(...garis.posisi((garis.panjang * i) / N))); g.strokeStyle = terang ? '#121212' : '#f3eee6'; g.lineWidth = 2.4; g.stroke();
    if (st.bintang) { const [x, y] = px(st.bintang.lon, st.bintang.lat); g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 4.6 : 11; g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); } g.closePath(); g.fillStyle = '#f4d06f'; g.fill(); g.strokeStyle = terang ? '#991b1b' : '#c11717'; g.lineWidth = 1.5; g.stroke(); }
    for (const [p, n] of [[garis.B, 'B'], [garis.B2, 'B′']]) { const [x, y] = px(...p); g.beginPath(); g.arc(x, y, 14, 0, 7); g.fillStyle = terang ? '#fff8f4' : '#f3eee6'; g.fill(); g.lineWidth = 3; g.strokeStyle = terang ? '#0b4a3e' : '#5adbb5'; g.stroke(); g.fillStyle = '#121212'; g.font = '700 14px "Schibsted Grotesk", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x, y + 0.5); }
  }
  const minta = () => { if (!jadwal) jadwal = requestAnimationFrame(gambar); };
  const jaga = () => { v.s = Math.max(Math.min(W / 51, H / 23) * 0.95, Math.min(260, v.s)); v.x = Math.max(93, Math.min(142, v.x)); v.y = Math.max(y0, Math.min(y1, v.y)); };
  const wilayah = ([x, y]) => [Math.max(92.2, Math.min(142.8, x)), Math.max(-13.8, Math.min(8.8, y))];

  // Sentuhan: ujung garis, badan garis, geser peta, cubit
  const jr = new Map(); let mode = null, awal = null, gerak = 0;
  const pos = (e) => { const r = kanvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const dekatGaris = (x, y) => { let m = 1e9; for (let i = 1; i < 24; i++) { const [a, b] = px(...st.garis.posisi((st.garis.panjang * i) / 24)); m = Math.min(m, Math.hypot(a - x, b - y)); } return m; };
  kanvas.addEventListener('pointerdown', (e) => {
    try { kanvas.setPointerCapture(e.pointerId); } catch { /* penunjuk sudah lepas */ }
    const p = pos(e); jr.set(e.pointerId, p); gerak = 0;
    if (jr.size === 2) { const [a, b] = [...jr.values()]; mode = 'cubit'; awal = { q: Math.hypot(a[0] - b[0], a[1] - b[1]), v: { ...v }, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    if (taruh) { mode = 'taruh'; return; }
    const da = Math.hypot(...px(...st.garis.B).map((q, i) => q - p[i])), db = Math.hypot(...px(...st.garis.B2).map((q, i) => q - p[i]));
    mode = Math.min(da, db) < 30 ? (da <= db ? 'B' : 'B2') : dekatGaris(...p) < 13 ? 'badan' : 'geser';
    awal = { p, v: { ...v }, B: st.garis.B, B2: st.garis.B2 };
  });
  kanvas.addEventListener('pointermove', (e) => {
    if (!jr.has(e.pointerId)) { if (e.pointerType === 'mouse' && st) { const p = pos(e), d = Math.min(...[st.garis.B, st.garis.B2].map((q) => Math.hypot(...px(...q).map((w, i) => w - p[i])))); kanvas.style.cursor = taruh ? 'crosshair' : d < 22 ? 'grab' : dekatGaris(...p) < 13 ? 'move' : 'default'; } return; }
    const p = pos(e), l = jr.get(e.pointerId); gerak += Math.hypot(p[0] - l[0], p[1] - l[1]); jr.set(e.pointerId, p);
    if (mode === 'cubit' && jr.size === 2) { const [a, b] = [...jr.values()], q = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; zum(awal.v, awal.c, q / awal.q, c); minta(); return; }
    if (gerak < 5) return;
    if (mode === 'geser') { v.x = awal.v.x - (p[0] - awal.p[0]) / v.s; v.y = awal.v.y + (p[1] - awal.p[1]) / v.s; jaga(); minta(); }
    else if (mode === 'B' || mode === 'B2') { const q = wilayah(ll(...p)), g2 = mode === 'B' ? [q, st.garis.B2] : [st.garis.B, q]; if (buatGaris(...g2).panjang >= 40) diGaris(...g2); }
    else if (mode === 'badan') { const a = ll(...awal.p), b = ll(...p), d = [b[0] - a[0], b[1] - a[1]], A = [awal.B[0] + d[0], awal.B[1] + d[1]], B = [awal.B2[0] + d[0], awal.B2[1] + d[1]]; if ([A, B].every((q) => wilayah(q).every((w, i) => Math.abs(w - q[i]) < 1e-9))) diGaris(A, B); }
  });
  const lepas = (e) => {
    if (!jr.delete(e.pointerId)) return; const p = pos(e);
    if (e.type === 'pointerup' && gerak < 6 && mode !== 'cubit') {
      if (mode === 'taruh') { const q = wilayah(ll(...p)); if (!taruh.a) { taruh.a = q; taruh.kabar(1); } else if (buatGaris(taruh.a, q).panjang >= 40) { const { a, kabar } = taruh; taruh = null; kabar(2); diGaris(a, q); } }
      else {
        let m = 16, h = null;
        for (const e2 of st.gempa) { const [x, y] = px(k.lon[e2.i], k.lat[e2.i]), d = Math.hypot(x - p[0], y - p[1]) - jari(k.m[e2.i]) * 0.5; if (d < m) { m = d; h = e2; } }
        if (st.liveGempa?.length) {
          for (const e2 of st.liveGempa) { const [x, y] = px(e2.ev.lon, e2.ev.lat), d = Math.hypot(x - p[0], y - p[1]) - Math.max(3, jari(e2.ev.mag) * 0.5) - 1; if (d < m) { m = d; h = { live: e2.ev, x: e2.x, s: e2.s }; } }
        }
        if (h) diKetuk(h);
      }
    }
    if (mode === 'geser' || mode === 'cubit') { kotor = true; minta(); }
    mode = jr.size ? 'tunggu' : null;
  };
  kanvas.addEventListener('pointerup', lepas); kanvas.addEventListener('pointercancel', lepas);
  function zum(v0, c0, f, c1 = c0) { v.s = v0.s * f; jaga(); v.x = v0.x + (c0[0] - W / 2) / v0.s - (c1[0] - W / 2) / v.s; v.y = v0.y - (c0[1] - H / 2) / v0.s + (c1[1] - H / 2) / v.s; jaga(); }
  let tw = 0; kanvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zum({ ...v }, pos(e), Math.exp(-e.deltaY * 0.004)); minta(); clearTimeout(tw); tw = setTimeout(() => { kotor = true; minta(); }, 160); }, { passive: false });

  return {
    ukur() { const r = kanvas.getBoundingClientRect(); if (!r.width) return; W = r.width; H = r.height; dpr = Math.min(2.5, devicePixelRatio || 1); kanvas.width = W * dpr; kanvas.height = H * dpr; jaga(); kotor = true; minta(); },
    set(s, filterBerubah) { st = s; if (filterBerubah) kotor = true; minta(); },
    setTema(t) { const next = t === 'light' ? 'light' : 'dark'; if (next === modeTema) return; modeTema = next; renderRaster(modeTema); kotor = true; minta(); },
    pas(garis, lebar = 60) { const q = [garis.posisi(0, lebar), garis.posisi(0, -lebar), garis.posisi(garis.panjang, lebar), garis.posisi(garis.panjang, -lebar)], x = q.map((p) => p[0]), y = q.map((p) => my(p[1])), a = Math.min(...x), b = Math.max(...x), c = Math.min(...y), d = Math.max(...y); v = { x: (a + b) / 2, y: (c + d) / 2, s: Math.min((W - 70) / (b - a), (H - 70) / (d - c)) }; jaga(); kotor = true; minta(); },
    perbesar(f) { zum({ ...v }, [W / 2, H / 2], f); kotor = true; minta(); },
    mulaiTaruh(kabar) { taruh = { kabar }; kabar(0); }, batalTaruh() { taruh = null; }, _px: px
  };
}
