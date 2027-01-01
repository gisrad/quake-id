import { buatGaris, bukaSlab, bukaTopo, bacaKatalog, kurvaSlab, gempaDiJalur, sampel, warna, TANGGA } from './inti.js';
import { gambarPenampang, tataLetak, gambarBola, angka, GELAP, TERANG } from './gambar.js';
import { buatPeta } from './peta.js';

const $ = (id) => document.getElementById(id);
const PRASETEL = [
  { nama: 'Jawa', B: [108.2, -10.59], B2: [109.92, -5.25], lebar: 120, zmaks: 300, bintang: 'usb000m7wd', sema: ['usp000afgk', 'usb000m7wd', 'us2000c4v8'] },
  { nama: 'Padang', B: [97.96, -2.64], B2: [101.9, 1.33], lebar: 75, zmaks: 300, bintang: 'usp000h237' },
  { nama: 'Aceh', B: [94.67, 2.19], B2: [98.54, 5.44], lebar: 75, zmaks: 300, bintang: 'official20041226005853450_30' },
  { nama: 'Laut Flores', B: [122.2, -11.6], B2: [122.6, -5.6], lebar: 100, zmaks: 700, bintang: 'usp0007jw8' },
  { nama: 'Laut Banda', B: [128.6, -10.6], B2: [127.9, -4.2], lebar: 90, zmaks: 700, bintang: 'usp000e8ys' },
  { nama: 'Sulawesi Utara', B: [121.9, 3.2], B2: [122.4, -0.9], lebar: 60, zmaks: 300, bintang: 'usp000gnur' },
  { nama: 'Laut Maluku', B: [122.6, 1.6], B2: [129.8, 2.0], lebar: 75, zmaks: 700, bintang: 'usc000sxh8' },
  { nama: 'Palu', B: [118.6, -0.35], B2: [121.2, -0.15], lebar: 60, zmaks: 100, bintang: 'us1000h3p4' }
];
let S = { B: PRASETEL[0].B, B2: PRASETEL[0].B2, lebar: 120, mmin: 4.5, sejak: 0, zmaks: 300, nbola: 3, samping: true, pita: true, baku: false, skala: innerWidth >= 900, bintang: null, sema: [], prasetel: 0 };
let D = null, peta = null, hasil = null, letak = [], antre = 0, filterLama = '';

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const dua = (n) => String(n).padStart(2, '0');
const wib = (t) => { const d = new Date(t + 7 * 36e5); return { tgl: `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`, jam: `${dua(d.getUTCHours())}.${dua(d.getUTCMinutes())} WIB`, th: d.getUTCFullYear() }; };
const koord = (lon, lat) => `${angka(Math.abs(lat), 2)}° ${lat < 0 ? 'LS' : 'LU'}, ${angka(lon, 2)}° BT`;
const el = (tag, teks, kelas) => { const e = document.createElement(tag); if (teks !== undefined) e.textContent = teks; if (kelas) e.className = kelas; return e; };
const np = (p) => { let s = Math.round(p.strike) % 360; return `${s}°/${Math.round(p.dip)}°/${String(Math.round(p.rake)).replace('-', '−')}°`; };

// ---------- memuat data ----------
async function ambil(nama) {
  const r = await fetch('/data/penampang/' + nama); if (!r.ok) throw new Error(`${nama}: HTTP ${r.status}`); return r.text();
}
async function muat() {
  const nama = ['katalog.csv', 'mekanisme.csv', 'slab2.json', 'topografi.json', 'palung.json', 'pantai.json']; let n = 0;
  const t = await Promise.all(nama.map(async (f) => { const x = await ambil(f); $('status').textContent = `Memuat data, ${++n} dari ${nama.length} berkas`; return x; }));
  D = { katalog: bacaKatalog(t[0], t[1]), slabs: JSON.parse(t[2]).map(bukaSlab), topo: bukaTopo(JSON.parse(t[3])), palung: JSON.parse(t[4]), pantai: JSON.parse(t[5]) };
}
function akhirKatalog() {
  const k = D.katalog;
  return { awal: wib(k.t[0]).tgl, akhir: wib(k.t[k.n - 1]).tgl, jumlah: k.n.toLocaleString('id-ID') };
}

// ---------- hitung ----------
function silangPalung(garis) {
  const out = [];
  for (const p of D.palung) { let a = null; for (const [x, y] of p.titik) { const b = garis.proyeksi(x, y); if (a && a.simpang < 0 !== b.simpang < 0 && Math.abs(a.simpang - b.simpang) < 200) { const t = a.simpang / (a.simpang - b.simpang), j = a.jarak + t * (b.jarak - a.jarak); if (j > 0 && j < garis.panjang) out.push({ x: j }); } a = b; } }
  return out;
}
function hitung() {
  const k = D.katalog, garis = buatGaris(S.B, S.B2), t0 = S.sejak ? Date.UTC(S.sejak, 0, 1) : -Infinity;
  const gempa = gempaDiJalur(k, garis, { lebar: S.lebar, mmin: S.mmin, t0, zmaks: S.zmaks, tanpaBaku: S.baku });
  const ada = new Map(gempa.map((e) => [e.i, e]));
  const sema = S.sema.map((i) => ada.get(i)).filter(Boolean);
  const otomatis = gempa.filter((e) => k.mek.has(e.i) && !S.sema.includes(e.i)).sort((a, b) => k.m[b.i] - k.m[a.i]);
  const bola = [...sema, ...otomatis.slice(0, Math.max(0, S.nbola - sema.length))].sort((a, b) => k.t[a.i] - k.t[b.i]);
  const th = bola.map((b) => wib(k.t[b.i]).th); bola.forEach((b, q) => { b.nama = th.filter((v) => v === th[q]).length > 1 ? wib(k.t[b.i]).tgl.replace(/ (\d+)$/, ' $1') : String(th[q]); });
  let bintang = null;
  if (S.bintang) { const q = S.bintang.i !== undefined ? { i: S.bintang.i, lon: k.lon[S.bintang.i], lat: k.lat[S.bintang.i], z: k.z[S.bintang.i] } : S.bintang, p = garis.proyeksi(q.lon, q.lat); bintang = { ...q, x: p.jarak, s: p.simpang, dalam: p.jarak >= 0 && p.jarak <= garis.panjang }; }
  hasil = { garis, kurva: kurvaSlab(garis, D.slabs), gempa, bola, bintang, palung: silangPalung(garis), t0 };
}
const bahanGambar = () => ({ garis: hasil.garis, kurva: S.zmaks ? hasil.kurva : [], topo: D.topo, palung: hasil.palung, gempa: hasil.gempa, katalog: D.katalog, zmaks: S.zmaks, bintang: hasil.bintang?.dalam ? hasil.bintang : null, bola: hasil.bola, pita: S.pita, tampakSamping: S.samping });

// ---------- tampilkan ----------
function gambar() {
  antre = 0; hitung();
  const c = $('penampang'), w = c.parentElement.clientWidth, t = tataLetak(w, hasil.garis.panjang, S.zmaks, S.skala), dpr = Math.min(3, devicePixelRatio || 1);
  c.width = w * dpr; c.height = t.tinggi * dpr; c.style.height = t.tinggi + 'px';
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); letak = gambarPenampang(g, w, t, bahanGambar()).letak;
  const kunci = [S.mmin, S.sejak].join(); peta.set({ garis: hasil.garis, lebar: S.lebar, gempa: hasil.gempa, bintang: hasil.bintang, mmin: S.mmin, t0: hasil.t0, t1: Infinity }, kunci !== filterLama); filterLama = kunci;
  const L = hasil.garis.panjang, n = hasil.gempa.length.toLocaleString('id-ID');
  $('ringkas').textContent = `${Math.round(L)} km ke arah ${Math.round(hasil.garis.azimut())}°, ${n} gempa dalam ±${S.lebar} km` + (S.skala ? '. Skala mendatar dan tegak sama.' : `. Kedalaman dibesarkan ${angka(t.ve)}×.`);
  c.setAttribute('aria-label', `Penampang jarak lawan kedalaman, ${n} gempa, kurva ${[...new Set(hasil.kurva.map((q) => q.nama))].join(', ') || 'lempeng tidak ada'}`);
  $('tanpa-slab').hidden = hasil.kurva.length > 0;
  $('koordinat').textContent = `B ${koord(...S.B)}  ke  B′ ${koord(...S.B2)}`;
  document.querySelectorAll('#prasetel button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === S.prasetel)));
  rincian(); tabelBola(); kendali();
}
const ulang = () => { if (!antre) antre = requestAnimationFrame(gambar); };
const ubah = (o) => { S = { ...S, ...o }; ulang(); };

function rincian() {
  const b = hasil.bintang, w = $('rincian'); w.replaceChildren(); if (!b) { w.append(el('p', 'Ketuk satu gempa di penampang atau di peta untuk menaruh bintang di kedalamannya.')); return; }
  const k = D.katalog, m = b.i !== undefined ? k.mek.get(b.i) : null, kiri = el('div');
  kiri.append(el('h3', b.i !== undefined ? `M ${angka(k.m[b.i])}, ${wib(k.t[b.i]).tgl}` : 'Titik yang Anda masukkan'));
  const dl = el('dl'), baris = (a, z) => { dl.append(el('dt', a), el('dd', z)); };
  if (b.i !== undefined) baris('Waktu', `${wib(k.t[b.i]).jam}`);
  baris('Letak', koord(b.lon, b.lat));
  baris('Hiposenter', `${angka(b.z)} km` + (b.i !== undefined && [10, 33, 35].includes(Math.round(b.z * 10) / 10) ? ' (kedalaman baku, bukan hasil hitungan)' : ''));
  if (m?.sentroid != null) baris('Sentroid', `${angka(m.sentroid)} km`);
  baris('Di penampang', b.dalam ? `${Math.round(b.x)} km dari B, ${Math.round(Math.abs(b.s))} km di ${b.s >= 0 ? 'kiri' : 'kanan'} garis` + (Math.abs(b.s) > S.lebar ? ' (di luar jalur)' : '') : 'di luar ujung garis, jadi bintangnya tidak tampil');
  const lapis = D.slabs.map((s) => ({ s, z: sampel(s.dep, b.lon, b.lat), u: sampel(s.unc, b.lon, b.lat) })).filter((q) => Number.isFinite(q.z)).sort((p, q) => Math.abs(p.z - b.z) - Math.abs(q.z - b.z));
  for (const q of lapis) { const d = b.z - q.z; baris(`Lempeng ${q.s.nama}`, `permukaan model ${angka(q.z, 0)} ± ${angka(q.u, 0)} km, jadi hiposenter ${Math.abs(d) < 0.5 ? 'tepat di permukaannya' : `${angka(Math.abs(d), 0)} km di ${d > 0 ? 'bawah' : 'atas'}nya`}`); }
  if (!lapis.length) baris('Lempeng', 'model Slab2 tidak mencakup titik ini');
  if (m) baris('NP1, NP2', `${np(m.np1)}, ${np(m.np2)}`);
  kiri.append(dl);
  if (b.i !== undefined) {
    const aksi = el('p', undefined, 'aksi');
    if (m) { const on = S.sema.includes(b.i), t = el('button', on ? 'Lepas bola fokalnya' : 'Sematkan bola fokalnya'); t.type = 'button'; t.id = 'semat'; t.onclick = () => ubah({ sema: on ? S.sema.filter((q) => q !== b.i) : [...S.sema, b.i] }); aksi.append(t); }
    const a = el('a', 'Halaman gempa ini di USGS'); a.href = 'https://earthquake.usgs.gov/earthquakes/eventpage/' + encodeURIComponent(k.id[b.i]); a.target = '_blank'; a.rel = 'noopener'; aksi.append(a); kiri.append(aksi);
  }
  w.append(kiri);
  if (m) { const f = el('figure'), c = gambarBola(m, { ukuran: 300, isi: warna(b.z), azGaris: S.samping ? hasil.garis.azimut(Math.max(0, Math.min(hasil.garis.panjang, b.x))) : null, sumbu: true }); const q = document.createElement('canvas'); q.width = q.height = 300; q.getContext('2d').drawImage(c, 0, 0); q.setAttribute('role', 'img'); q.setAttribute('aria-label', 'Bola fokal'); f.append(q, el('figcaption', S.samping ? 'Bola fokal dilihat dari samping, sejajar penampang' : 'Bola fokal tampak peta, belahan bawah')); w.append(f); }
}
function tabelBola() {
  const tb = $('tabel-bola'); tb.replaceChildren(); const k = D.katalog; $('kotak-tabel').hidden = !hasil.bola.length; $('tanpa-bola').hidden = hasil.bola.length > 0;
  for (const b of hasil.bola) { const m = k.mek.get(b.i), tr = el('tr'), w = wib(k.t[b.i]), btn = el('button', w.tgl, 'taut'); btn.type = 'button'; btn.onclick = () => ubah({ bintang: { i: b.i } }); const td = el('td'); td.append(btn); tr.append(td, el('td', angka(k.m[b.i])), el('td', `${angka(k.z[b.i], 0)} km`), el('td', np(m.np1)), el('td', np(m.np2))); tb.append(tr); }
}
function kendali() {
  const isi = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
  isi('lebar', S.lebar); $('lebar-o').textContent = `±${S.lebar} km`; isi('mmin', S.mmin); $('mmin-o').textContent = `M ${angka(S.mmin)}`; isi('nbola', S.nbola); $('nbola-o').textContent = String(S.nbola);
  isi('zmaks', S.zmaks); isi('sejak', S.sejak); $('samping').value = S.samping ? 'samping' : 'peta'; $('pita').checked = S.pita; $('baku').checked = S.baku; $('skala').checked = S.skala;
}
function pakai(i) {
  const p = PRASETEL[i], k = D.katalog, sema = (p.sema || [p.bintang]).map((q) => k.indeks.get(q)).filter((q) => q !== undefined);
  const bi = k.indeks.get(p.bintang);
  S = { ...S, B: p.B, B2: p.B2, lebar: p.lebar, zmaks: p.zmaks, sema, bintang: bi !== undefined ? { i: bi } : null, nbola: Math.max(3, sema.length), prasetel: i, mmin: 4.5, sejak: 0, baku: false };
  gambar(); peta.pas(hasil.garis, S.lebar);
}

// ---------- unduhan ----------
function simpan(nama, isi, jenis) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(isi instanceof Blob ? isi : new Blob([isi], { type: jenis })); a.download = nama; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000); $('catat-unduh').textContent = `${nama} disimpan.`;
}
function gambarCetak() {
  const w = 1000, sk = 2.4, t = tataLetak(w, hasil.garis.panjang, S.zmaks, S.skala), c = document.createElement('canvas'); c.width = w * sk; c.height = (t.tinggi + 26) * sk;
  const g = c.getContext('2d'); g.scale(sk, sk); g.fillStyle = '#fff'; g.fillRect(0, 0, w, t.tinggi + 26); gambarPenampang(g, w, t, bahanGambar(), TERANG);
  g.fillStyle = '#4b5666'; g.font = '500 12px "Schibsted Grotesk", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText(`B ${koord(...S.B)} ke B′ ${koord(...S.B2)}, jalur ±${S.lebar} km, M ≥ ${angka(S.mmin)}, s.d. ${akhirKatalog().akhir}. Gempa: USGS/ISC-GEM. Mekanisme: GCMT/USGS. Lempeng: Slab2 (Hayes dkk., 2018). Topografi: GEBCO.`, 14, t.tinggi + 12, w - 28);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
function csvJalur() {
  const k = D.katalog; return 'id,waktu_utc,lon,lat,kedalaman_km,mag,jarak_km,simpangan_km,np1_strike,np1_dip,np1_rake,np2_strike,np2_dip,np2_rake\n' + [...hasil.gempa].sort((a, b) => k.t[a.i] - k.t[b.i]).map((e) => { const m = k.mek.get(e.i), q = m ? [m.np1, m.np2].flatMap((p) => [p.strike, p.dip, p.rake].map((v) => v.toFixed(0))) : Array(6).fill(''); return [k.id[e.i], new Date(k.t[e.i]).toISOString().slice(0, 16), k.lon[e.i].toFixed(3), k.lat[e.i].toFixed(3), k.z[e.i].toFixed(1), k.m[e.i].toFixed(1), e.x.toFixed(1), e.s.toFixed(1), ...q].join(); }).join('\n');
}

// ---------- pasang ----------
function pasang() {
  $('prasetel').replaceChildren(...PRASETEL.map((p, i) => { const b = el('button', p.nama); b.type = 'button'; b.onclick = () => pakai(i); return b; }));
  peta = buatPeta($('peta'), { ...D, diGaris: (B, B2) => ubah({ B, B2, prasetel: -1 }), diKetuk: (e) => ubah({ bintang: { i: e.i } }) });
  $('besar').onclick = () => peta.perbesar(1.6); $('kecil').onclick = () => peta.perbesar(1 / 1.6); $('pas').onclick = () => peta.pas(hasil.garis, S.lebar);
  const baru = $('baru'), petunjuk = $('petunjuk'), biasa = petunjuk.textContent; let menunggu = false;
  baru.onclick = () => { if (menunggu) { menunggu = false; peta.batalTaruh(); petunjuk.textContent = biasa; baru.textContent = 'Garis baru'; return; } menunggu = true; baru.textContent = 'Batal'; peta.mulaiTaruh((n) => { petunjuk.textContent = n === 0 ? 'Ketuk peta untuk titik B.' : n === 1 ? 'Sekarang ketuk titik B′.' : biasa; if (n === 2) { menunggu = false; baru.textContent = 'Garis baru'; } }); };
  $('balik').onclick = () => ubah({ B: S.B2, B2: S.B, prasetel: -1 });
  for (const id of ['lebar', 'mmin', 'nbola']) $(id).oninput = (e) => ubah({ [id]: +e.target.value });
  for (const id of ['zmaks', 'sejak']) $(id).onchange = (e) => ubah({ [id]: +e.target.value });
  for (const id of ['pita', 'baku', 'skala']) $(id).onchange = (e) => ubah({ [id]: e.target.checked });
  $('samping').onchange = (e) => ubah({ samping: e.target.value === 'samping' });
  $('penampang').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let m = 18, h = null; for (const [a, b, q, ev] of letak) { const d = Math.hypot(a - x, b - y) - q; if (d < m) { m = d; h = ev; } } if (h) ubah({ bintang: { i: h.i } }); };
  $('titik').onsubmit = (e) => { e.preventDefault(); const q = (id) => parseFloat($(id).value.replace(',', '.').replace('−', '-')), lon = q('t-lon'), lat = q('t-lat'), z = q('t-z'), g = $('galat'); if (!(lon >= 92 && lon <= 143 && lat >= -14 && lat <= 9 && z >= 0 && z <= 700)) { g.textContent = 'Isi bujur 92 sampai 143, lintang −14 sampai 9, dan kedalaman 0 sampai 700 km.'; return; } g.textContent = ''; ubah({ bintang: { lon, lat, z } }); };
  $('png').onclick = async () => simpan('penampang-hiposenter.png', await gambarCetak()); $('csv').onclick = () => simpan('gempa-di-jalur.csv', csvJalur(), 'text/csv');
  $('tangga').style.background = `linear-gradient(90deg, ${TANGGA.map((t) => `rgb(${t.slice(1).join()}) ${((t[0] / 700) * 100).toFixed(1)}%`).join()})`;
  let lw = 0; new ResizeObserver(() => { const w = $('panel-penampang').clientWidth; peta.ukur(); if (w !== lw) { lw = w; ulang(); } }).observe($('panel-penampang')); new ResizeObserver(() => peta.ukur()).observe($('peta'));
}
async function mulai() {
  try { await muat(); } catch (e) { $('status').textContent = 'Datanya gagal dimuat. Muat ulang halaman ini. (' + e.message + ')'; return; }
  pasang();
  const meta = akhirKatalog();
  if ($('rentang-katalog')) $('rentang-katalog').textContent = `Gempa M ≥ 4,5 dari ${meta.awal} sampai ${meta.akhir}, bukan data live.`;
  if ($('info-katalog')) $('info-katalog').textContent = `${meta.jumlah} gempa M ≥ 4,5 dari ${meta.awal} sampai ${meta.akhir}`;
  $('status').hidden = true; $('isi').hidden = false; peta.ukur(); pakai(0);
  document.fonts?.ready.then(ulang);
}
mulai();
