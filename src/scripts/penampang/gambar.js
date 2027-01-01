// Menggambar penampang dan bola fokal ke canvas. Menerima data jadi, tidak membaca DOM.
import { warna, sumbuBola, kompresi, titikSumbu, sampel } from './inti.js';

export const GELAP = { latar: '#141413', bidang: '#1e1e1c', tinta: '#f3eee6', redup: '#b5afa5', garis: '#383632', kisi: '#2a2926', slab: '#f3eee6', pita: 'rgba(181,175,165,.18)', laut: '#1a3a52', darat: '#5a6349', bintang: '#f4d06f', silang: '#5adbb5', tepi: 'rgba(10,10,9,.78)', bolaTerang: '#f3eee6', bolaTepi: '#141413' };
export const TERANG = { latar: '#fff8f4', bidang: '#ffffff', tinta: '#121212', redup: '#55524e', garis: '#121212', kisi: '#e5ddd5', slab: '#121212', pita: 'rgba(18,18,18,.12)', laut: '#cfe0eb', darat: '#d6ccb4', bintang: '#f4d06f', silang: '#0b4a3e', tepi: 'rgba(18,18,18,.55)', bolaTerang: '#ffffff', bolaTepi: '#121212' };

const cacheBola = new Map();
/** Bola fokal sebagai canvas kecil (kopel ganda terbaik, proyeksi sama luas). */
export function gambarBola(mek, { ukuran = 64, isi = '#d33', azGaris = null, tema = GELAP, sumbu = false }) {
  const kunci = [ukuran, isi, azGaris === null ? 'p' : azGaris.toFixed(1), tema === GELAP, sumbu, ...mek.n, ...mek.d].join();
  if (cacheBola.has(kunci)) return cacheBola.get(kunci);
  const c = document.createElement('canvas'); c.width = c.height = ukuran;
  const g = c.getContext('2d', { willReadFrequently: true }), s = sumbuBola(azGaris), im = g.createImageData(ukuran, ukuran), R = ukuran / 2 - 1.5;
  const hex = (h) => { g.fillStyle = h; g.fillRect(0, 0, 1, 1); return g.getImageData(0, 0, 1, 1).data; };
  const A = hex(isi), Z = hex(tema.bolaTerang); g.clearRect(0, 0, ukuran, ukuran);
  for (let j = 0; j < ukuran; j++) for (let i = 0; i < ukuran; i++) {
    let on = 0, off = 0;
    for (const u of [0.17, 0.5, 0.83]) for (const v of [0.17, 0.5, 0.83]) {
      const q = kompresi(mek, s, (i + u - ukuran / 2) / R, (ukuran / 2 - j - v) / R);
      if (q === true) on++; else if (q === false) off++;
    }
    const t = on + off; if (!t) continue;
    const o = 4 * (j * ukuran + i); for (let k = 0; k < 3; k++) im.data[o + k] = (A[k] * on + Z[k] * off) / t; im.data[o + 3] = (255 * t) / 9;
  }
  g.putImageData(im, 0, 0);
  g.strokeStyle = tema.bolaTepi; g.lineWidth = Math.max(1, ukuran / 36); g.beginPath(); g.arc(ukuran / 2, ukuran / 2, R, 0, 7); g.stroke();
  if (sumbu) for (const [q, nama] of [[mek.P, 'P'], [mek.T, 'T']]) {
    const [x, y] = titikSumbu(q, s), px = ukuran / 2 + x * R * 0.86, py = ukuran / 2 - y * R * 0.86;
    g.fillStyle = tema.bolaTepi; g.font = `700 ${Math.round(ukuran / 8)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = ukuran / 26; g.strokeStyle = tema.bolaTerang; g.strokeText(nama, px, py); g.fillText(nama, px, py);
  }
  if (cacheBola.size > 400) cacheBola.clear();
  cacheBola.set(kunci, c); return c;
}

export const jari = (m) => Math.max(2.1, 1.9 + (m - 4.5) * 2.1);
const langkahBagus = (rentang, n) => { const k = rentang / n, p = 10 ** Math.floor(Math.log10(k)); return [1, 2, 2.5, 5, 10].map((v) => v * p).find((v) => v >= k); };
function bintang(g, x, y, r, isi, tepi) {
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; g.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); }
  g.closePath(); g.fillStyle = isi; g.fill(); g.lineWidth = 1.6; g.strokeStyle = tepi; g.stroke();
}
function berlianLive(g, x, y, r, isi, tema) {
  g.save();
  g.beginPath();
  g.moveTo(x, y - r - 1.4);
  g.lineTo(x + r + 1.4, y);
  g.lineTo(x, y + r + 1.4);
  g.lineTo(x - r - 1.4, y);
  g.closePath();
  g.fillStyle = tema.bidang;
  g.fill();
  g.lineWidth = 1.8;
  g.strokeStyle = tema.silang;
  g.stroke();

  g.beginPath();
  g.moveTo(x, y - r + 0.8);
  g.lineTo(x + r - 0.8, y);
  g.lineTo(x, y + r - 0.8);
  g.lineTo(x - r + 0.8, y);
  g.closePath();
  g.fillStyle = isi;
  g.fill();
  g.restore();
}
export const angka = (v, d = 1) => v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Ukuran bidang gambar untuk lebar CSS tertentu. Skala sama = 1 km mendatar sama panjang dengan 1 km ke bawah. */
export function tataLetak(lebar, panjang, zmaks, skalaSama) {
  const kiri = lebar < 520 ? 57 : 62, kanan = lebar < 520 ? 12 : 18, topo = lebar < 520 ? 34 : 42, atas = 30, bawah = 46;
  const w = lebar - kiri - kanan, h = skalaSama ? Math.max(90, (w * zmaks) / panjang) : Math.max(250, Math.min(w * 0.82, 460));
  return { kiri, kanan, atas, topo, bawah, w, h, y0: atas + topo, tinggi: atas + topo + h + bawah, ve: (h / zmaks) / (w / panjang) };
}

/**
 * d = { garis, kurva, topo, palung:[{x,nama}], gempa:[{i,x,s}], katalog, zmaks, bintang:{x,z,label}, bola:[{i,x,nama}], pita, tampakSamping }
 * Mengembalikan fungsi letak (km -> px) dan posisi titik untuk deteksi sentuhan.
 */
export function gambarPenampang(g, lebar, t, d, tema = GELAP) {
  const { garis, katalog: k, zmaks } = d, L = garis.panjang;
  const X = (x) => t.kiri + (x / L) * t.w, Y = (z) => t.y0 + (z / zmaks) * t.h, kecil = lebar < 520, fs = 13;
  const huruf = (b, u) => `${b} ${u}px "Schibsted Grotesk", system-ui, sans-serif`;
  g.fillStyle = tema.latar; g.fillRect(0, 0, lebar, t.tinggi);
  g.fillStyle = tema.bidang; g.fillRect(t.kiri, t.atas, t.w, t.topo + t.h);

  // Pita topografi dan batimetri: -8 sampai +4 km, dibesarkan
  const T = (m) => t.atas + 2 + ((4000 - Math.max(-8000, Math.min(4000, m))) / 12000) * (t.topo - 4), muka = T(0), n = Math.max(60, Math.round(t.w / 3)), prof = [];
  for (let i = 0; i <= n; i++) { const x = (L * i) / n; prof.push([X(x), sampel(d.topo, ...garis.posisi(x))]); }
  g.save(); g.beginPath(); g.rect(t.kiri, t.atas, t.w, t.topo); g.clip();
  g.fillStyle = tema.laut; g.fillRect(t.kiri, muka, t.w, t.topo);
  g.beginPath(); g.moveTo(t.kiri, t.y0); for (const [x, m] of prof) g.lineTo(x, T(m)); g.lineTo(t.kiri + t.w, t.y0); g.closePath(); g.fillStyle = tema.darat; g.fill(); g.restore();

  // Kisi dan sumbu
  g.font = huruf(500, fs); g.lineWidth = 1; g.textBaseline = 'middle'; g.textAlign = 'right';
  const dz = langkahBagus(zmaks, t.h < 160 ? 3 : 6), dx = langkahBagus(L, kecil ? 4 : 7);
  for (let z = 0; z <= zmaks + 1e-6; z += dz) { const y = Math.round(Y(z)) + 0.5; g.strokeStyle = tema.kisi; g.beginPath(); g.moveTo(t.kiri, y); g.lineTo(t.kiri + t.w, y); g.stroke(); g.fillStyle = tema.redup; g.fillText(z ? `−${z}` : '0', t.kiri - 6, y); }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (let x = 0; x <= L + 1e-6; x += dx) { const px = Math.round(X(x)) + 0.5; g.strokeStyle = tema.kisi; g.beginPath(); g.moveTo(px, t.y0); g.lineTo(px, t.y0 + t.h); g.stroke(); g.fillStyle = tema.redup; if (px < lebar - 14) g.fillText(String(x), px, t.y0 + t.h + 6); }
  g.fillStyle = tema.redup; g.fillText('Jarak dari B (km)', t.kiri + t.w / 2, t.y0 + t.h + 25);
  g.save(); g.translate(10, t.y0 + t.h / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle'; g.fillText('Kedalaman (km)', 0, 0); g.restore();
  g.font = huruf(700, 17); g.fillStyle = tema.tinta; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText('B', t.kiri, 15); g.textAlign = 'right'; g.fillText('B′', t.kiri + t.w, 15);

  g.save(); g.beginPath(); g.rect(t.kiri, t.atas, t.w, t.topo + t.h); g.clip();
  // Palung
  for (const p of d.palung) { const x = X(p.x), y = T(sampel(d.topo, ...garis.posisi(p.x))); g.fillStyle = tema.tinta; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5, y - 9); g.lineTo(x + 5, y - 9); g.fill(); }
  // Ketidakpastian dan kurva lempeng
  if (d.pita) for (const c of d.kurva) { g.beginPath(); c.titik.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p.x), Y(Math.max(0, p.z - p.u)))); [...c.titik].reverse().forEach((p) => g.lineTo(X(p.x), Y(p.z + p.u))); g.fillStyle = tema.pita; g.fill(); }
  // Gempa, yang besar di belakang supaya yang kecil tetap terlihat
  const urut = [...d.gempa].sort((a, b) => k.m[b.i] - k.m[a.i]), letak = [];
  g.lineWidth = 0.7; g.strokeStyle = tema.tepi;
  for (const e of urut) { const x = X(e.x), y = Y(k.z[e.i]), r = jari(k.m[e.i]); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = warna(k.z[e.i]); g.fill(); g.stroke(); letak.push([x, y, r, e]); }
  g.lineWidth = 2.2; g.strokeStyle = tema.slab; g.lineJoin = 'round';
  for (const c of d.kurva) { g.beginPath(); c.titik.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p.x), Y(p.z))); g.stroke(); }
  if (d.liveGempa?.length) {
    const urutLive = [...d.liveGempa].sort((a, b) => b.ev.mag - a.ev.mag);
    for (const e of urutLive) {
      const x = X(e.x), y = Y(e.ev.depth), r = Math.max(3.6, jari(e.ev.mag) + 0.8);
      berlianLive(g, x, y, r, warna(e.ev.depth), tema);
      letak.push([x, y, r + 2, { live: e.ev, x: e.x, s: e.s }]);
    }
  }
  g.restore();

  // Nama lempeng di ujung kurva yang terlihat
  g.font = huruf(600, fs); const kotak = [];
  const tulis = (s, x, y, rata, w = tema.tinta) => {
    y = Math.max(t.y0 + 10, y); const l = g.measureText(s).width; let a = rata === 'left' ? x : rata === 'right' ? x - l : x - l / 2; a = Math.max(t.kiri + 3, Math.min(t.kiri + t.w - l - 3, a));
    for (let q = 0; q < 6 && kotak.some((b) => a < b[2] && a + l > b[0] && y - 9 < b[3] && y + 9 > b[1]); q++) y += 18;
    kotak.push([a - 3, y - 9, a + l + 3, y + 9]); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = tema.bidang; g.lineJoin = 'round'; g.strokeText(s, a, y); g.fillStyle = w; g.fillText(s, a, y);
  };

  // Bola fokal: digeser bila bertumpuk, garis tipis menunjuk hiposenter aslinya
  const rb = kecil ? 15 : 18, bola = d.bola.map((b) => ({ ...b, hx: X(b.x), hy: Y(k.z[b.i]), px: X(b.x), py: Y(k.z[b.i]) }));
  for (let it = 0; it < 80; it++) for (let i = 0; i < bola.length; i++) for (let j = i + 1; j < bola.length; j++) {
    const a = bola[i], b = bola[j]; let ux = b.px - a.px, uy = b.py - a.py; const q = Math.hypot(ux, uy) || 1e-3, min = 2 * rb + 5;
    if (q < min) { if (q < 0.01) { ux = 1; uy = 0; } const s = (min - q) / 2 / q; a.px -= ux * s; a.py -= uy * s; b.px += ux * s; b.py += uy * s; }
  }
  const sb = d.bintang && d.bintang.z <= zmaks ? [X(d.bintang.x), Y(d.bintang.z)] : null;
  for (let it = 0; it < 60; it++) for (const a of bola) {
    if (sb) { const ux = a.px - sb[0], uy = a.py - sb[1], q = Math.hypot(ux, uy), min = rb + 15; if (q < min) { const [vx, vy] = q < 1 ? [0.8, -0.6] : [ux / q, uy / q]; a.px = sb[0] + vx * min; a.py = sb[1] + vy * min; } }
    for (const b of bola) if (b !== a) { const ux = b.px - a.px, uy = b.py - a.py, q = Math.hypot(ux, uy) || 1e-3, min = 2 * rb + 5; if (q < min) { const s = (min - q) / 2 / q; a.px -= ux * s; a.py -= uy * s; b.px += ux * s; b.py += uy * s; } }
  }
  for (const b of bola) { b.px = Math.max(t.kiri + rb, Math.min(t.kiri + t.w - rb, b.px)); b.py = Math.max(t.y0 + rb * 0.4, Math.min(t.y0 + t.h - rb, b.py)); }
  for (const b of bola) if (Math.hypot(b.px - b.hx, b.py - b.hy) > 4) { g.strokeStyle = tema.tinta; g.lineWidth = 1; g.beginPath(); g.moveTo(b.hx, b.hy); g.lineTo(b.px, b.py); g.stroke(); g.beginPath(); g.arc(b.hx, b.hy, 2.5, 0, 7); g.fillStyle = tema.tinta; g.fill(); }
  const tabrak = (x0, y0, x1, y1) => kotak.some((q) => x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]);
  for (const b of bola) kotak.push([b.px - rb, b.py - rb, b.px + rb, b.py + rb]);
  let lb = null;
  if (sb) {
    kotak.push([sb[0] - 13, sb[1] - 13, sb[0] + 13, sb[1] + 13]); g.font = huruf(700, 14);
    const s = `Hiposenter ${angka(d.bintang.z)} km`, l = g.measureText(s).width, ka = t.kiri + t.w - l - 8, ki = t.kiri + 8, x4 = sb[0] > t.kiri + t.w * 0.6 ? [ki, ka] : [ka, ki];
    const pilih = x4.flatMap((x) => [[x, sb[1] - 14], [x, sb[1] + 14]]).filter(([, y]) => y > t.y0 + 9 && y < t.y0 + t.h - 9), q = pilih.find(([x, y]) => !tabrak(x - 5, y - 10, x + l + 5, y + 10)) || pilih[0] || [x4[0], Math.max(t.y0 + 12, Math.min(t.y0 + t.h - 12, sb[1]))];
    lb = { s, l, x: q[0], y: q[1] }; kotak.push([q[0] - 5, q[1] - 10, q[0] + l + 5, q[1] + 10]); g.font = huruf(600, fs);
  }
  for (const b of bola) {
    const im = gambarBola(k.mek.get(b.i), { ukuran: rb * 6, isi: warna(k.z[b.i]), azGaris: d.tampakSamping ? garis.azimut(b.x) : null, tema });
    g.drawImage(im, b.px - rb, b.py - rb, 2 * rb, 2 * rb);
    letak.push([b.px, b.py, rb, b]);
  }
  for (const b of bola) {
    const l = g.measureText(b.nama).width, m = rb + 5;
    const q = [[b.px + m, b.py], [b.px - m - l, b.py], [b.px - l / 2, b.py - rb - 11], [b.px - l / 2, b.py + rb + 11], [b.px + m, b.py - 14], [b.px + m, b.py + 14]].find(([x, y]) => x > t.kiri + 2 && x + l < t.kiri + t.w - 2 && y > t.y0 + 8 && y < t.y0 + t.h - 8 && !tabrak(x - 2, y - 9, x + l + 2, y + 9));
    if (q) tulis(b.nama, q[0], q[1], 'left'); else tulis(b.nama, b.px + m, b.py, 'left');
  }
  const berlabel = new Set();
  for (const c of [...d.kurva].sort((a, b) => b.titik.length - a.titik.length)) { const v = c.titik.filter((p) => p.z <= zmaks); if (v.length < 4 || berlabel.has(c.nama)) continue; berlabel.add(c.nama); const turun = v.at(-1).z > v[0].z, p = v[Math.floor((v.length - 1) * (turun ? 0.8 : 0.2))]; tulis(c.nama, X(p.x) + (turun ? 14 : -14), Y(p.z) - 6, turun ? 'left' : 'right', tema.tinta); }

  // Bintang pada kedalaman sebenarnya
  if (d.bintang && d.bintang.z <= zmaks) {
    const x = X(d.bintang.x), y = Y(d.bintang.z);
    g.strokeStyle = tema.silang; g.lineWidth = 1.8; g.setLineDash([7, 5]); g.beginPath(); g.moveTo(t.kiri, y); g.lineTo(t.kiri + t.w, y); g.moveTo(x, t.atas); g.lineTo(x, t.y0 + t.h); g.stroke(); g.setLineDash([]);
    bintang(g, x, y, kecil ? 11 : 13, tema.bintang, tema === GELAP ? '#c11717' : '#991b1b');
    g.font = huruf(700, 14); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = tema.bidang; g.globalAlpha = 0.88; g.fillRect(lb.x - 5, lb.y - 10, lb.l + 10, 20); g.globalAlpha = 1; g.fillStyle = tema.silang; g.fillText(lb.s, lb.x, lb.y);
  }
  g.strokeStyle = tema.garis; g.lineWidth = 1; g.strokeRect(t.kiri + 0.5, t.atas + 0.5, t.w, t.topo + t.h); g.beginPath(); g.moveTo(t.kiri, t.y0 + 0.5); g.lineTo(t.kiri + t.w, t.y0 + 0.5); g.stroke();
  return { X, Y, letak };
}
