// node scripts/check-section.mjs : mencocokkan hitungan inti dengan nilai acuan.
import { readFileSync as baca } from 'node:fs';
import { buatGaris, bacaKatalog, bukaSlab, kurvaSlab } from '../src/scripts/penampang/inti.js';
const d = (n) => baca(new URL('../public/data/penampang/' + n, import.meta.url), 'utf8'); let gagal = 0;
const cek = (nama, a, b, tol) => { const ok = Math.abs(a - b) <= tol; if (!ok) gagal++; console.log(ok ? 'cocok ' : 'GAGAL ', nama, a.toFixed(2), 'acuan', b); };
// Acuan jarak: GeographicLib (elipsoid WGS84)
for (const [B, B2, lon, lat, j, s] of [[[108.2, -10.59], [109.92, -5.25], 107.854765, -9.300106, 124.05, 80], [[108.2, -10.59], [109.92, -5.25], 109.929669, -8.196411, 310.13, -100], [[108.2, -10.59], [109.92, -5.25], 109.491816, -5.70177, 558.24, 30], [[97.96, -2.64], [101.9, 1.33], 98.240342, -1.33492, 124.09, 80], [[97.96, -2.64], [101.9, 1.33], 100.566616, -1.294337, 310.23, -100], [[97.96, -2.64], [101.9, 1.33], 101.315323, 1.124678, 558.42, 30], [[122.6, 1.6], [129.8, 2.0], 123.999252, 2.404578, 160.47, 80], [[122.6, 1.6], [129.8, 2.0], 126.249166, 0.900593, 401.16, -100], [[122.6, 1.6], [129.8, 2.0], 129.065423, 2.232245, 722.09, 30]]) { const p = buatGaris(B, B2).proyeksi(lon, lat); cek('jarak', p.jarak, j, 1); cek('simpangan', p.simpang, s, 0.2); }
// Acuan bidang nodal: ObsPy mt2plane dari tensor yang sama
const k = bacaKatalog(d('katalog.csv'), d('mekanisme.csv'));
for (const [id, s1, d1, r1, s2, d2, r2] of [['us1000h3p4', 86.54, 74.07, -156.47, 349.72, 67.43, -17.29], ['usp000h237', 69.21, 50.85, 137.58, 189.19, 58.46, 47.80], ['usp000afgk', 48.43, 32.04, -158.62, 300.06, 78.85, -59.77], ['us2000c4v8', 51.72, 60.33, 162.17, 150.77, 74.57, 30.90]]) {
  const m = k.mek.get(k.indeks.get(id)); [[m.np1.strike, s1], [m.np1.dip, d1], [m.np1.rake, r1], [m.np2.strike, s2], [m.np2.dip, d2], [m.np2.rake, r2]].forEach(([a, b]) => cek(id, a, b, 0.05));
}
// Slab2 di garis Jawa mencapai 300 km sekitar 505 km dari B (di gambar contoh sekitar 512 km)
const c = kurvaSlab(buatGaris([108.2, -10.59], [109.92, -5.25]), JSON.parse(d('slab2.json')).map(bukaSlab))[0].titik; cek('Slab2 300 km', c.find((p) => p.z >= 300).x, 505, 5);
console.log(gagal ? gagal + ' gagal' : 'Semua cocok'); process.exit(gagal ? 1 : 0);
