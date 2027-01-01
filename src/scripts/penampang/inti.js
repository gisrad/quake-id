// Hitungan inti penampang hiposenter. Tanpa DOM dan tanpa pustaka, jadi bisa dipakai di mana saja.
export const R_BUMI = 6371;
const RAD = Math.PI / 180;

// ---------- garis B–B' pada bola ----------
export function xyz(lon, lat) {
  const a = lon * RAD, b = lat * RAD, c = Math.cos(b);
  return [c * Math.cos(a), c * Math.sin(a), Math.sin(b)];
}
export const titik = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const silang = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const satuan = (a) => { const n = Math.hypot(...a) || 1; return a.map((v) => v / n); };

/** Garis lingkaran besar dari B ke B'. `jarak` = km dari B, `simpang` = km ke kiri (+) atau kanan (-) garis. */
export function buatGaris(B, B2) {
  const a = xyz(...B), b = xyz(...B2);
  const n = satuan(silang(a, b)), m = silang(n, a); // a dan m merentang bidang garis
  // Jari-jari kelengkungan elipsoid WGS84 searah garis (Rj) dan tegak lurus garis (Rs), supaya km tidak meleset ~0,6%.
  const lt = ((B[1] + B2[1]) / 2) * RAD, e2 = 0.00669438, w = 1 - e2 * Math.sin(lt) ** 2;
  const N = 6378.137 / Math.sqrt(w), M = (N * (1 - e2)) / w, az = azimut(...B, ...B2) * RAD, c2 = Math.cos(az) ** 2;
  const Rj = 1 / (c2 / M + (1 - c2) / N), Rs = 1 / ((1 - c2) / M + c2 / N);
  const panjang = Math.atan2(titik(b, m), titik(b, a)) * Rj;
  const garis = {
    B, B2, a, m, n, panjang, Rj, Rs,
    proyeksi(lon, lat) {
      const p = xyz(lon, lat);
      return { jarak: Math.atan2(titik(p, m), titik(p, a)) * Rj, simpang: Math.asin(Math.max(-1, Math.min(1, titik(p, n)))) * Rs };
    },
    /** Lon/lat pada `jarak` km dari B, digeser `simpang` km tegak lurus garis. */
    posisi(jarak, simpang = 0) {
      const t = jarak / Rj, s = simpang / Rs, ct = Math.cos(t), st = Math.sin(t), cs = Math.cos(s), ss = Math.sin(s);
      const p = [0, 1, 2].map((i) => (a[i] * ct + m[i] * st) * cs + n[i] * ss);
      return [Math.atan2(p[1], p[0]) / RAD, Math.asin(p[2]) / RAD];
    },
    /** Azimut garis (derajat dari utara) pada `jarak` km dari B. */
    azimut(jarak = 0) {
      const [x1, y1] = garis.posisi(jarak), [x2, y2] = garis.posisi(jarak + 1);
      return azimut(x1, y1, x2, y2);
    }
  };
  return garis;
}
export function azimut(lon1, lat1, lon2, lat2) {
  const d = (lon2 - lon1) * RAD, a = lat1 * RAD, b = lat2 * RAD;
  return (Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / RAD + 360) % 360;
}
export function tujuan(lon, lat, az, km) {
  const t = km / R_BUMI, a = az * RAD, p = lat * RAD;
  const q = Math.asin(Math.sin(p) * Math.cos(t) + Math.cos(p) * Math.sin(t) * Math.cos(a));
  return [lon + Math.atan2(Math.sin(a) * Math.sin(t) * Math.cos(p), Math.cos(t) - Math.sin(p) * Math.sin(q)) / RAD, q / RAD];
}

// ---------- kisi Slab2 dan topografi ----------
function bukaBaris(baris, nx, ny, skala) {
  const z = new Float32Array(nx * ny).fill(NaN);
  baris.forEach((ruas, j) => { for (const r of ruas) { let v = 0; for (let k = 1; k < r.length; k++) { v += r[k]; z[j * nx + r[0] + k - 1] = v * skala; } } });
  return z;
}
export function bukaSlab(s) {
  const ux = Math.ceil(s.nx / 2), uy = Math.ceil(s.ny / 2);
  return { kode: s.kode, nama: s.nama, berkas: s.berkas,
    dep: { lon0: s.lon0, lat0: s.lat0, d: s.d, nx: s.nx, ny: s.ny, z: bukaBaris(s.dep, s.nx, s.ny, 0.1) },
    unc: { lon0: s.lon0, lat0: s.lat0, d: s.du, nx: ux, ny: uy, z: bukaBaris(s.unc, ux, uy, 1) } };
}
export const bukaTopo = (t) => ({ lon0: t.lon0, lat0: t.lat0, d: t.d, nx: t.nx, ny: t.ny, z: Float32Array.from(t.z.flat()) });
/** Interpolasi bilinear. NaN bila simpul terdekat kosong, jadi lempeng tidak pernah diperpanjang keluar modelnya. */
export function sampel(g, lon, lat) {
  const fx = (lon - g.lon0) / g.d, fy = (lat - g.lat0) / g.d, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  const ambil = (a, b) => (a < 0 || b < 0 || a >= g.nx || b >= g.ny ? NaN : g.z[b * g.nx + a]);
  if (!Number.isFinite(ambil(Math.round(fx), Math.round(fy)))) return NaN;
  let s = 0, w = 0;
  for (const [a, b, k] of [[i, j, (1 - u) * (1 - v)], [i + 1, j, u * (1 - v)], [i, j + 1, (1 - u) * v], [i + 1, j + 1, u * v]]) {
    const z = ambil(a, b); if (Number.isFinite(z)) { s += k * z; w += k; }
  }
  return w ? s / w : NaN;
}
/** Kurva tiap lempeng di sepanjang garis: daftar ruas berisi {x, z, u} (jarak km, kedalaman km, ketidakpastian km). */
export function kurvaSlab(garis, slabs, langkah = 2) {
  const hasil = [];
  for (const s of slabs) {
    let ruas = [];
    const tutup = () => { if (ruas.length > 2) hasil.push({ kode: s.kode, nama: s.nama, titik: ruas }); ruas = []; };
    const n = Math.max(1, Math.round(garis.panjang / langkah));
    for (let k = 0; k <= n; k++) {
      const x = (garis.panjang * k) / n, [lon, lat] = garis.posisi(x), z = sampel(s.dep, lon, lat);
      if (Number.isFinite(z)) ruas.push({ x, z, u: sampel(s.unc, lon, lat) }); else tutup();
    }
    tutup();
  }
  return hasil;
}

// ---------- mekanisme fokal ----------
// Tensor momen memakai sumbu (r, t, p) = (atas, selatan, timur). Vektor di bawah memakai (utara, timur, bawah).
function eigen3(M) { // Jacobi untuk matriks simetris 3x3
  const a = M.map((r) => [...r]), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 60; it++) {
    let p = 0, q = 1;
    for (const [i, j] of [[0, 2], [1, 2]]) if (Math.abs(a[i][j]) > Math.abs(a[p][q])) { p = i; q = j; }
    if (Math.abs(a[p][q]) < 1e-14) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
  }
  return [0, 1, 2].map((i) => ({ nilai: a[i][i], vektor: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => y.nilai - x.nilai);
}
const keNED = ([r, t, p]) => [-t, p, -r];
function bidang(n, d) { // normal dan arah gelincir -> strike/dip/rake (Aki & Richards)
  if (n[2] > 0) { n = n.map((v) => -v); d = d.map((v) => -v); }
  const dip = Math.acos(Math.min(1, -n[2])), str = Math.atan2(-n[0], n[1]);
  const rake = Math.atan2((-d[2] * 1) / Math.max(1e-9, Math.sin(dip)), d[0] * Math.cos(str) + d[1] * Math.sin(str));
  return { strike: (str / RAD + 360) % 360, dip: dip / RAD, rake: rake / RAD };
}
/** Kopel ganda terbaik dari tensor {mrr,mtt,mpp,mrt,mrp,mtp}: bidang nodal NP1/NP2, normal, gelincir, sumbu P/T. */
export function mekanisme(t) {
  const e = eigen3([[t.mrr, t.mrt, t.mrp], [t.mrt, t.mtt, t.mtp], [t.mrp, t.mtp, t.mpp]]);
  const T = satuan(keNED(e[0].vektor)), P = satuan(keNED(e[2].vektor)), k = Math.SQRT1_2;
  const n = T.map((v, i) => (v + P[i]) * k), d = T.map((v, i) => (v - P[i]) * k);
  const [np1, np2] = [bidang(n, d), bidang(d, n)].sort((a, b) => a.strike - b.strike);
  const dev = e.map((x) => x.nilai - (e[0].nilai + e[1].nilai + e[2].nilai) / 3), besar = Math.max(Math.abs(dev[0]), Math.abs(dev[2]));
  return { np1, np2, n, d, T, P, nonDC: besar ? (200 * Math.abs(dev[1])) / besar : 0 };
}
/** Kopel ganda murni dari parameter bidang nodal (derajat, konvensi Aki & Richards). */
export function mekDariNodal(strike, dip, rake) {
  const s = strike * RAD, dp = dip * RAD, rk = rake * RAD;
  const n = [-Math.sin(dp) * Math.sin(s), Math.sin(dp) * Math.cos(s), -Math.cos(dp)];
  const d = [
    Math.cos(rk) * Math.cos(s) + Math.cos(dp) * Math.sin(rk) * Math.sin(s),
    Math.cos(rk) * Math.sin(s) - Math.cos(dp) * Math.sin(rk) * Math.cos(s),
    -Math.sin(dp) * Math.sin(rk)
  ];
  const T = satuan(n.map((v, i) => v + d[i])), P = satuan(n.map((v, i) => v - d[i]));
  const [np1, np2] = [bidang(n, d), bidang(d, n)].sort((a, b) => a.strike - b.strike);
  return { np1, np2, n, d, T, P, nonDC: 0 };
}
/** Klasifikasi kinematika sesar berdasarkan sudut rake (derajat). */
export function klasifikasiMekanisme(rake) {
  if (rake >= 45 && rake <= 135) return 'Sesar Naik';
  if (rake >= -135 && rake <= -45) return 'Sesar Turun';
  return 'Sesar Geser';
}
/** Sumbu proyeksi bola fokal. azGaris = null: tampak peta (belahan bawah). Bila diisi azimut garis: tampak samping, belahan di belakang bidang penampang. */
export function sumbuBola(azGaris = null) {
  if (azGaris === null) return { pusat: [0, 0, 1], kanan: [0, 1, 0], atas: [1, 0, 0] };
  const a = azGaris * RAD, l = a - Math.PI / 2;
  return { pusat: [Math.cos(l), Math.sin(l), 0], kanan: [Math.cos(a), Math.sin(a), 0], atas: [0, 0, -1] };
}
/** Benar bila arah (x, y) di cakram satuan (y ke atas, proyeksi sama luas) berada di kuadran kompresi. null di luar cakram. */
export function kompresi(m, s, x, y) {
  const r2 = x * x + y * y; if (r2 > 1) return null;
  const c = 1 - r2, k = Math.sqrt(2 - r2); // rho = sqrt(2) sin(i/2): cos i = 1 - rho^2, sin i / rho = sqrt(2 - rho^2)
  let u = 0, v = 0;
  for (let i = 0; i < 3; i++) { const g = s.pusat[i] * c + (s.kanan[i] * x + s.atas[i] * y) * k; u += g * m.n[i]; v += g * m.d[i]; }
  return u * v > 0;
}
export function titikSumbu(q, s) { // letak sumbu P atau T di cakram
  let g = titik(q, s.pusat); const b = g < 0 ? q.map((v) => -v) : q; g = Math.abs(g);
  const k = 1 / Math.sqrt(1 + g); return [titik(b, s.kanan) * k, titik(b, s.atas) * k];
}

// ---------- data ----------
export function bacaCSV(teks) {
  const b = teks.trim().split(/\r?\n/), h = b[0].split(',');
  return { kolom: h, baris: b.slice(1).map((r) => r.split(',')) };
}
export function bacaKatalog(teks, teksMek) {
  const { baris } = bacaCSV(teks), n = baris.length;
  const k = { n, id: new Array(n), t: new Float64Array(n), lon: new Float32Array(n), lat: new Float32Array(n), z: new Float32Array(n), m: new Float32Array(n), v: new Float32Array(3 * n), mek: new Map(), indeks: new Map() };
  baris.forEach((r, i) => {
    k.id[i] = r[0]; k.t[i] = Date.parse(r[1] + 'Z'); k.lon[i] = +r[2]; k.lat[i] = +r[3]; k.z[i] = +r[4]; k.m[i] = +r[5];
    k.v.set(xyz(+r[2], +r[3]), 3 * i); k.indeks.set(r[0], i);
  });
  for (const r of bacaCSV(teksMek).baris) {
    const i = k.indeks.get(r[0]); if (i === undefined) continue;
    const [mrr, mtt, mpp, mrt, mrp, mtp] = r.slice(3).map(Number);
    k.mek.set(i, { sumber: r[1], sentroid: r[2] === '' ? null : +r[2], ...mekanisme({ mrr, mtt, mpp, mrt, mrp, mtp }) });
  }
  return k;
}
/** Gempa di dalam jalur ±lebar km. Hasil: larik {i, x, s} (indeks, jarak dari B, simpangan). */
export function gempaDiJalur(k, garis, { lebar, mmin = 0, t0 = -Infinity, t1 = Infinity, zmaks = 1000, tanpaBaku = false }) {
  const { a, m, n, panjang, Rj, Rs } = garis, sinL = Math.sin(lebar / Rs), out = [];
  for (let i = 0; i < k.n; i++) {
    if (k.m[i] < mmin || k.t[i] < t0 || k.t[i] >= t1 || k.z[i] > zmaks) continue;
    const x = k.v[3 * i], y = k.v[3 * i + 1], z = k.v[3 * i + 2], s = x * n[0] + y * n[1] + z * n[2];
    if (s > sinL || s < -sinL) continue;
    const j = Math.atan2(x * m[0] + y * m[1] + z * m[2], x * a[0] + y * a[1] + z * a[2]) * Rj;
    if (j < 0 || j > panjang) continue;
    if (tanpaBaku && KEDALAMAN_BAKU.has(Math.round(k.z[i] * 10) / 10)) continue;
    out.push({ i, x: j, s: Math.asin(s) * Rs });
  }
  return out;
}
/** Kedalaman yang ditetapkan analis bila data kurang, bukan hasil hitungan. */
export const KEDALAMAN_BAKU = new Set([10, 33, 35]);
export const TANGGA = [[0, 214, 40, 40], [35, 240, 62, 36], [70, 247, 122, 32], [100, 250, 166, 38], [150, 247, 224, 70], [200, 104, 211, 90], [240, 40, 190, 150], [300, 56, 150, 240], [450, 96, 120, 245], [700, 160, 120, 240]];
export function warna(z) {
  let i = 1; while (i < TANGGA.length - 1 && z > TANGGA[i][0]) i++;
  const a = TANGGA[i - 1], b = TANGGA[i], t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
  return `rgb(${[1, 2, 3].map((c) => Math.round(a[c] + (b[c] - a[c]) * t)).join(',')})`;
}
