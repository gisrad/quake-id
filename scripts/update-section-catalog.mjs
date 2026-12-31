// Menambah gempa baru dari USGS ComCat ke public/data/penampang/katalog.csv (mekanisme fokal tidak ikut diperbarui).
// Pakai: npm run update:section
import { readFile, writeFile } from 'node:fs/promises';
const BERKAS = process.argv[2] || new URL('../public/data/penampang/katalog.csv', import.meta.url), API = process.env.COMCAT_URL || 'https://earthquake.usgs.gov/fdsnws/event/1/query';
const lama = (await readFile(BERKAS, 'utf8')).trim().split('\n'), id = new Set(lama.slice(1).map((r) => r.split(',')[0]));
let dari = new Date(lama.at(-1).split(',')[1] + 'Z'); const kini = new Date(); const baru = [];
const rapi = (v, n) => String(+(+v).toFixed(n));
while (dari < kini) { // per 180 hari supaya di bawah batas 20.000 gempa per permintaan
  const sampai = new Date(Math.min(+kini, +dari + 180 * 864e5));
  const q = new URLSearchParams({ format: 'csv', starttime: dari.toISOString().slice(0, 19), endtime: sampai.toISOString().slice(0, 19), minmagnitude: '4.5', minlatitude: '-14', maxlatitude: '9', minlongitude: '92', maxlongitude: '143', orderby: 'time-asc', eventtype: 'earthquake' });
  const r = await fetch(`${API}?${q}`); if (!r.ok && r.status !== 204) throw new Error(`ComCat HTTP ${r.status}`);
  const b = (await r.text()).trim().split('\n'), h = b[0].split(','), k = (n) => h.indexOf(n);
  for (const s of b.slice(1)) { // kolom sebelum "place" tidak pernah berisi koma, jadi split biasa aman
    const c = s.split(','), n = c[k('id')]; if (!n || id.has(n) || c[k('depth')] === '' || c[k('mag')] === '') continue; id.add(n);
    baru.push([n, c[k('time')].slice(0, 16), rapi(c[k('longitude')], 3), rapi(c[k('latitude')], 3), rapi(c[k('depth')], 1), rapi(c[k('mag')], 1)].join());
  }
  console.log(dari.toISOString().slice(0, 10), 'sampai', sampai.toISOString().slice(0, 10), b.length - 1, 'gempa'); dari = sampai;
}
await writeFile(BERKAS, [...lama, ...baru].join('\n') + '\n'); console.log('Ditambahkan', baru.length, 'gempa. Perbarui juga tanggal akhir di src/pages/penampang.astro dan src/scripts/penampang/app.js.');
