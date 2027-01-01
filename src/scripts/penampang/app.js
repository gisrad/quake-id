import {
  buatGaris, bukaSlab, bukaTopo, bacaKatalog, kurvaSlab, gempaDiJalur, sampel, warna,
  TANGGA, R_BUMI, KEDALAMAN_BAKU, mekanisme, mekDariNodal, klasifikasiMekanisme
} from './inti.js';
import { gambarPenampang, tataLetak, gambarBola, angka, GELAP, TERANG } from './gambar.js';
import { buatPeta } from './peta.js';
import { computeGutenbergRichter, renderGrSvg } from '../seismo-stats.js';
import { getTheme, initTheme } from '../theme.js';

initTheme();
let temaAktif = getTheme();
const temaGambar = () => (temaAktif === 'light' ? TERANG : GELAP);
const grPalette = () =>
  temaAktif === 'light'
    ? { svgGrid: '#d6cdc5', svgLabel: '#55524e', crustal: '#c81e32', mega: '#b45309', user: '#047857', slab: '#0369a1' }
    : { svgGrid: '#383632', svgLabel: '#b5afa5', crustal: '#ff5c6c', mega: '#ffb020', user: '#34d399', slab: '#5cc8ff' };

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
let S = { B: PRASETEL[0].B, B2: PRASETEL[0].B2, lebar: 120, mmin: 4.5, sejak: 0, zmaks: 300, nbola: 3, samping: true, pita: true, baku: false, skala: innerWidth >= 900, live30: false, bintang: null, sema: [], prasetel: 0 };
let D = null, peta = null, hasil = null, letak = [], antre = 0, filterLama = '';
let liveDedup = null, liveLoading = false, liveError = '', liveFetchedAt = null, liveTotalRaw = 0, liveDedupCount = 0;

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const dua = (n) => String(n).padStart(2, '0');
const wib = (t) => { const d = new Date(t + 7 * 36e5); return { tgl: `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`, jam: `${dua(d.getUTCHours())}.${dua(d.getUTCMinutes())} WIB`, th: d.getUTCFullYear() }; };
const koord = (lon, lat) => `${angka(Math.abs(lat), 2)}° ${lat < 0 ? 'LS' : 'LU'}, ${angka(lon, 2)}° BT`;
const el = (tag, teks, kelas) => { const e = document.createElement(tag); if (teks !== undefined) e.textContent = teks; if (kelas) e.className = kelas; return e; };
const np = (p) => { let s = Math.round(p.strike) % 360; return `${s}°/${Math.round(p.dip)}°/${String(Math.round(p.rake)).replace('-', '−')}°`; };
const RAD = Math.PI / 180;
function jarakKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_BUMI * Math.asin(Math.min(1, Math.sqrt(a)));
}
function sumberLabel(src) {
  if (!src) return 'Live API';
  if (src === 'USGS') return 'USGS ComCat';
  if (src.startsWith('BMKG')) return `BMKG (${src.replace('BMKG_', '')})`;
  return src;
}
function mekanismeDariLive(mt) {
  if (!mt) return null;
  if ([mt.mrr, mt.mtt, mt.mpp, mt.mrt, mt.mrp, mt.mtp].every((v) => Number.isFinite(Number(v)))) {
    return mekanisme({ mrr: +mt.mrr, mtt: +mt.mtt, mpp: +mt.mpp, mrt: +mt.mrt, mrp: +mt.mrp, mtp: +mt.mtp });
  }
  if (mt.np1 && Number.isFinite(+mt.np1.strike) && Number.isFinite(+mt.np1.dip) && Number.isFinite(+mt.np1.rake)) {
    return mekDariNodal(+mt.np1.strike, +mt.np1.dip, +mt.np1.rake);
  }
  return null;
}
function deduplikasiLive(events) {
  const k = D.katalog;
  const valid = (events || []).filter((ev) => ev && Number.isFinite(+ev.ts) && Number.isFinite(+ev.lon) && Number.isFinite(+ev.lat) && Number.isFinite(+ev.depth) && Number.isFinite(+ev.mag));
  if (!valid.length) return [];
  let minT = Infinity, maxT = -Infinity;
  for (const ev of valid) { const ms = +ev.ts * 1000; if (ms < minT) minT = ms; if (ms > maxT) maxT = ms; }
  const kandidat = [];
  for (let i = 0; i < k.n; i++) {
    if (k.t[i] >= minT - 120000 && k.t[i] <= maxT + 120000) kandidat.push(i);
  }
  return valid.filter((ev) => {
    const ms = +ev.ts * 1000;
    for (const i of kandidat) {
      if (Math.abs(k.t[i] - ms) <= 120000 && jarakKm(k.lon[i], k.lat[i], +ev.lon, +ev.lat) <= 95) return false;
    }
    return true;
  }).map((ev) => ({
    ...ev,
    ts: +ev.ts,
    lon: +ev.lon,
    lat: +ev.lat,
    depth: +ev.depth,
    mag: +ev.mag
  }));
}
function perbaruiKolofon() {
  if (!D) return;
  const meta = akhirKatalog();
  const node = $('rentang-katalog');
  if (!node) return;
  if (S.live30 && liveDedup !== null && !liveError) {
    const stempel = liveFetchedAt ? wib(liveFetchedAt * 1000) : null;
    node.textContent = `Gempa M ≥ 4,5 dari ${meta.awal} sampai ${meta.akhir} + overlay live 30 hari (${liveDedupCount} baru dari ${liveTotalRaw} kejadian${stempel ? `, diperbarui ${stempel.tgl} ${stempel.jam}` : ''}).`;
  } else {
    node.textContent = `Gempa M ≥ 4,5 dari ${meta.awal} sampai ${meta.akhir}, bukan data live.`;
  }
}
function perbaruiCatatanLive() {
  const note = $('live-note');
  if (!note) return;
  note.classList.toggle('is-error', Boolean(liveError));
  if (!S.live30) {
    note.hidden = true;
    note.textContent = '';
    return;
  }
  note.hidden = false;
  if (liveLoading) {
    note.textContent = 'Memuat gempa 30 hari terakhir dari /api/quakes...';
  } else if (liveError) {
    note.textContent = `Gagal memuat data live 30 hari (${liveError}). Menampilkan arsip statis saja.`;
  } else if (liveDedup !== null) {
    const nJalur = hasil?.liveGempa?.length || 0;
    note.textContent = `Overlay live aktif: ${nJalur} kejadian di koridor aktif (${liveDedupCount} unik setelah deduplikasi 120 dtk / 95 km dari ${liveTotalRaw} kejadian 30 hari).`;
  }
}
async function muatLive30() {
  if (liveLoading || liveDedup !== null) {
    perbaruiCatatanLive();
    perbaruiKolofon();
    return;
  }
  liveLoading = true;
  liveError = '';
  perbaruiCatatanLive();
  try {
    const res = await fetch('/api/quakes?hours=720', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    const raw = Array.isArray(payload?.events) ? payload.events : [];
    liveTotalRaw = raw.length;
    liveDedup = deduplikasiLive(raw);
    liveDedupCount = liveDedup.length;
    liveFetchedAt = Number.isFinite(payload?.generated_at) ? payload.generated_at : Math.floor(Date.now() / 1000);
  } catch (err) {
    liveError = err?.message || 'jaringan gagal';
  } finally {
    liveLoading = false;
    perbaruiKolofon();
    ulang();
  }
}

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
  const liveGempa = [];
  if (S.live30 && liveDedup?.length) {
    for (const ev of liveDedup) {
      const tMs = ev.ts * 1000;
      if (ev.mag < S.mmin || tMs < t0 || ev.depth > S.zmaks) continue;
      if (S.baku && KEDALAMAN_BAKU.has(Math.round(ev.depth * 10) / 10)) continue;
      const p = garis.proyeksi(ev.lon, ev.lat);
      if (p.jarak < 0 || p.jarak > garis.panjang || Math.abs(p.simpang) > S.lebar) continue;
      liveGempa.push({ ev, x: p.jarak, s: p.simpang });
    }
  }
  const ada = new Map(gempa.map((e) => [e.i, e]));
  const sema = S.sema.map((i) => ada.get(i)).filter(Boolean);
  const otomatis = gempa.filter((e) => k.mek.has(e.i) && !S.sema.includes(e.i)).sort((a, b) => k.m[b.i] - k.m[a.i]);
  const bola = [...sema, ...otomatis.slice(0, Math.max(0, S.nbola - sema.length))].sort((a, b) => k.t[a.i] - k.t[b.i]);
  const th = bola.map((b) => wib(k.t[b.i]).th); bola.forEach((b, q) => { b.nama = th.filter((v) => v === th[q]).length > 1 ? wib(k.t[b.i]).tgl.replace(/ (\d+)$/, ' $1') : String(th[q]); });
  let bintang = null;
  if (S.bintang) {
    const q = S.bintang.i !== undefined
      ? { i: S.bintang.i, lon: k.lon[S.bintang.i], lat: k.lat[S.bintang.i], z: k.z[S.bintang.i] }
      : S.bintang.live
        ? { live: S.bintang.live, lon: S.bintang.live.lon, lat: S.bintang.live.lat, z: S.bintang.live.depth }
        : S.bintang;
    const p = garis.proyeksi(q.lon, q.lat);
    bintang = { ...q, x: p.jarak, s: p.simpang, dalam: p.jarak >= 0 && p.jarak <= garis.panjang };
  }
  hasil = { garis, kurva: kurvaSlab(garis, D.slabs), gempa, liveGempa, bola, bintang, palung: silangPalung(garis), t0 };
}
const bahanGambar = () => ({ garis: hasil.garis, kurva: S.zmaks ? hasil.kurva : [], topo: D.topo, palung: hasil.palung, gempa: hasil.gempa, liveGempa: hasil.liveGempa, katalog: D.katalog, zmaks: S.zmaks, bintang: hasil.bintang?.dalam ? hasil.bintang : null, bola: hasil.bola, pita: S.pita, tampakSamping: S.samping });

function perbaruiGr() {
  const svg = $('gr-svg');
  if (!svg || !hasil) return;
  const k = D.katalog;
  const mags = hasil.gempa.map((e) => k.m[e.i]);
  for (const e of hasil.liveGempa) mags.push(e.ev.mag);
  const gr = computeGutenbergRichter(mags);
  renderGrSvg(svg, gr, grPalette());
  const nEl = $('gr-n'), mcEl = $('gr-mc'), bEl = $('gr-b'), aEl = $('gr-a'), noteEl = $('gr-note');
  if (nEl) nEl.textContent = gr.nTotal.toLocaleString('id-ID');
  if (mcEl) mcEl.textContent = gr.mc !== null && Number.isFinite(gr.mc) ? angka(gr.mc, 1) : '—';
  if (bEl) bEl.textContent = gr.valid ? `${angka(gr.b, 2)} ± ${angka(gr.sigmaB, 2)}` : '—';
  if (aEl) aEl.textContent = gr.valid ? angka(gr.a, 2) : '—';
  if (noteEl) {
    noteEl.classList.toggle('is-warn', !gr.valid);
    if (!gr.valid) {
      noteEl.textContent = `${gr.reason} (Saat ini: ${gr.nAboveMc} dari ${gr.nTotal} kejadian pada M ≥ Mc.)`;
    } else {
      noteEl.textContent = `Estimasi Maximum Curvature (Mc) dan Aki-Utsu MLE pada ${gr.nAboveMc.toLocaleString('id-ID')} kejadian M ≥ ${angka(gr.mc, 1)} (rentang bin 0,1; galat σb Shi & Bolt, 1982)${S.live30 && hasil.liveGempa.length ? ` termasuk ${hasil.liveGempa.length} kejadian live.` : '.'}`;
    }
  }
}

// ---------- tampilkan ----------
function gambar() {
  antre = 0; hitung();
  const c = $('penampang'), w = c.parentElement.clientWidth, t = tataLetak(w, hasil.garis.panjang, S.zmaks, S.skala), dpr = Math.min(3, devicePixelRatio || 1);
  c.width = w * dpr; c.height = t.tinggi * dpr; c.style.height = t.tinggi + 'px';
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); letak = gambarPenampang(g, w, t, bahanGambar(), temaGambar()).letak;
  const kunci = [S.mmin, S.sejak].join(); peta.set({ garis: hasil.garis, lebar: S.lebar, gempa: hasil.gempa, liveGempa: hasil.liveGempa, bintang: hasil.bintang, mmin: S.mmin, t0: hasil.t0, t1: Infinity }, kunci !== filterLama); filterLama = kunci;
  const L = hasil.garis.panjang, n = hasil.gempa.length.toLocaleString('id-ID');
  const liveTag = S.live30 && hasil.liveGempa.length ? ` + ${hasil.liveGempa.length} live` : '';
  $('ringkas').textContent = `${Math.round(L)} km ke arah ${Math.round(hasil.garis.azimut())}°, ${n} gempa${liveTag} dalam ±${S.lebar} km` + (S.skala ? '. Skala mendatar dan tegak sama.' : `. Kedalaman dibesarkan ${angka(t.ve)}×.`);
  c.setAttribute('aria-label', `Penampang jarak lawan kedalaman, ${n} gempa${liveTag}, kurva ${[...new Set(hasil.kurva.map((q) => q.nama))].join(', ') || 'lempeng tidak ada'}`);
  $('tanpa-slab').hidden = hasil.kurva.length > 0;
  $('koordinat').textContent = `B ${koord(...S.B)}  ke  B′ ${koord(...S.B2)}`;
  document.querySelectorAll('#prasetel button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === S.prasetel)));
  perbaruiKolofon(); perbaruiCatatanLive(); perbaruiGr(); rincian(); tabelBola(); kendali();
}
const ulang = () => { if (!antre && D) antre = requestAnimationFrame(gambar); };
const ubah = (o) => { S = { ...S, ...o }; ulang(); };

function rincian() {
  const b = hasil.bintang, w = $('rincian'); w.replaceChildren(); if (!b) { w.append(el('p', 'Ketuk satu gempa di penampang atau di peta untuk menaruh bintang di kedalamannya.')); return; }
  const k = D.katalog, evLive = b.live || null;
  const m = b.i !== undefined ? k.mek.get(b.i) : (evLive ? mekanismeDariLive(evLive.mt) : null);
  const kiri = el('div');
  const h3 = el('h3', b.i !== undefined ? `M ${angka(k.m[b.i])}, ${wib(k.t[b.i]).tgl}` : evLive ? `M ${angka(evLive.mag)}, ${wib(evLive.ts * 1000).tgl}` : 'Titik yang Anda masukkan');
  if (evLive) h3.append(el('span', 'Live', 'live-badge'));
  kiri.append(h3);
  const dl = el('dl'), baris = (a, z) => { dl.append(el('dt', a)); const dd = el('dd'); if (z instanceof Node) dd.append(z); else dd.textContent = z; dl.append(dd); };
  if (b.i !== undefined) baris('Waktu', `${wib(k.t[b.i]).jam}`);
  if (evLive) {
    baris('Sumber', sumberLabel(evLive.src));
    baris('Waktu', `${wib(evLive.ts * 1000).jam}`);
    if (evLive.place) baris('Lokasi', evLive.place);
  }
  baris('Letak', koord(b.lon, b.lat));
  baris('Hiposenter', `${angka(b.z)} km` + ((b.i !== undefined || evLive) && KEDALAMAN_BAKU.has(Math.round(b.z * 10) / 10) ? ' (kedalaman baku, bukan hasil hitungan)' : ''));
  if (m?.sentroid != null) baris('Sentroid', `${angka(m.sentroid)} km`);
  baris('Di penampang', b.dalam ? `${Math.round(b.x)} km dari B, ${Math.round(Math.abs(b.s))} km di ${b.s >= 0 ? 'kiri' : 'kanan'} garis` + (Math.abs(b.s) > S.lebar ? ' (di luar jalur)' : '') : 'di luar ujung garis, jadi bintangnya tidak tampil');
  const lapis = D.slabs.map((s) => ({ s, z: sampel(s.dep, b.lon, b.lat), u: sampel(s.unc, b.lon, b.lat) })).filter((q) => Number.isFinite(q.z)).sort((p, q) => Math.abs(p.z - b.z) - Math.abs(q.z - b.z));
  for (const q of lapis) { const d = b.z - q.z; baris(`Lempeng ${q.s.nama}`, `permukaan model ${angka(q.z, 0)} ± ${angka(q.u, 0)} km, jadi hiposenter ${Math.abs(d) < 0.5 ? 'tepat di permukaannya' : `${angka(Math.abs(d), 0)} km di ${d > 0 ? 'bawah' : 'atas'}nya`}`); }
  if (!lapis.length) baris('Lempeng', 'model Slab2 tidak mencakup titik ini');
  if (evLive?.felt) baris('Dirasakan BMKG', evLive.felt);
  if (evLive?.pager && ['green', 'yellow', 'orange', 'red'].includes(evLive.pager)) {
    const pWrap = el('span');
    pWrap.append(el('span', `PAGER ${evLive.pager}`, `pager-pill pager-${evLive.pager}`), document.createTextNode(' (skala dampak USGS, bukan peringatan tsunami)'));
    baris('Dampak USGS', pWrap);
  }
  if (evLive?.emscFelt > 0) baris('Laporan EMSC', `${evLive.emscFelt} laporan warga (tidak terverifikasi)`);
  if (m) {
    baris('NP1, NP2', `${np(m.np1)}, ${np(m.np2)}`);
    baris('Klasifikasi', `${klasifikasiMekanisme(m.np1.rake)}${evLive?.mt?.src ? ` (${evLive.mt.src})` : ''}`);
  }
  kiri.append(dl);
  if (b.i !== undefined) {
    const aksi = el('p', undefined, 'aksi');
    if (m) { const on = S.sema.includes(b.i), t = el('button', on ? 'Lepas bola fokalnya' : 'Sematkan bola fokalnya'); t.type = 'button'; t.id = 'semat'; t.onclick = () => ubah({ sema: on ? S.sema.filter((q) => q !== b.i) : [...S.sema, b.i] }); aksi.append(t); }
    const a = el('a', 'Halaman gempa ini di USGS'); a.href = 'https://earthquake.usgs.gov/earthquakes/eventpage/' + encodeURIComponent(k.id[b.i]); a.target = '_blank'; a.rel = 'noopener'; aksi.append(a); kiri.append(aksi);
  } else if (evLive) {
    const aksi = el('p', undefined, 'aksi');
    const url = evLive.url || (!String(evLive.id || '').startsWith('bmg') && !String(evLive.id || '').startsWith('bmkg:') ? 'https://earthquake.usgs.gov/earthquakes/eventpage/' + encodeURIComponent(evLive.id) : 'https://inatews.bmkg.go.id/');
    const labelTaut = url.includes('bmkg.go.id') ? 'Info resmi BMKG InaTEWS' : 'Halaman kejadian di katalog';
    const a = el('a', labelTaut); a.href = url; a.target = '_blank'; a.rel = 'noopener'; aksi.append(a); kiri.append(aksi);
  }
  w.append(kiri);
  if (m) { const f = el('figure'), c = gambarBola(m, { ukuran: 300, isi: warna(b.z), azGaris: S.samping ? hasil.garis.azimut(Math.max(0, Math.min(hasil.garis.panjang, b.x))) : null, tema: temaGambar(), sumbu: true }); const q = document.createElement('canvas'); q.width = q.height = 300; q.getContext('2d').drawImage(c, 0, 0); q.setAttribute('role', 'img'); q.setAttribute('aria-label', 'Bola fokal'); f.append(q, el('figcaption', S.samping ? 'Bola fokal dilihat dari samping, sejajar penampang' : 'Bola fokal tampak peta, belahan bawah')); w.append(f); }
}
function tabelBola() {
  const tb = $('tabel-bola'); tb.replaceChildren(); const k = D.katalog; $('kotak-tabel').hidden = !hasil.bola.length; $('tanpa-bola').hidden = hasil.bola.length > 0;
  for (const b of hasil.bola) { const m = k.mek.get(b.i), tr = el('tr'), w = wib(k.t[b.i]), btn = el('button', w.tgl, 'taut'); btn.type = 'button'; btn.onclick = () => ubah({ bintang: { i: b.i } }); const td = el('td'); td.append(btn); tr.append(td, el('td', angka(k.m[b.i])), el('td', `${angka(k.z[b.i], 0)} km`), el('td', np(m.np1)), el('td', np(m.np2))); tb.append(tr); }
}
function kendali() {
  const isi = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
  isi('lebar', S.lebar); $('lebar-o').textContent = `±${S.lebar} km`; isi('mmin', S.mmin); $('mmin-o').textContent = `M ${angka(S.mmin)}`; isi('nbola', S.nbola); $('nbola-o').textContent = String(S.nbola);
  isi('zmaks', S.zmaks); isi('sejak', S.sejak); $('samping').value = S.samping ? 'samping' : 'peta'; $('pita').checked = S.pita; $('baku').checked = S.baku; $('skala').checked = S.skala; $('live30').checked = S.live30;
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
  g.fillStyle = '#55524e'; g.font = '500 12px "Schibsted Grotesk", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const liveKet = S.live30 && hasil.liveGempa.length ? ` + ${hasil.liveGempa.length} live 30h` : '';
  g.fillText(`B ${koord(...S.B)} ke B′ ${koord(...S.B2)}, jalur ±${S.lebar} km, M ≥ ${angka(S.mmin)}, s.d. ${akhirKatalog().akhir}${liveKet}. Gempa: USGS/ISC-GEM${S.live30 ? '/BMKG' : ''}. Mekanisme: GCMT/USGS. Lempeng: Slab2 (Hayes dkk., 2018). Topografi: GEBCO.`, 14, t.tinggi + 12, w - 28);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
function csvJalur() {
  const k = D.katalog;
  const rows = [
    ...hasil.gempa.map((e) => {
      const m = k.mek.get(e.i);
      const q = m ? [m.np1, m.np2].flatMap((p) => [p.strike, p.dip, p.rake].map((v) => v.toFixed(0))) : Array(6).fill('');
      return { t: k.t[e.i], line: [k.id[e.i], new Date(k.t[e.i]).toISOString().slice(0, 16), k.lon[e.i].toFixed(3), k.lat[e.i].toFixed(3), k.z[e.i].toFixed(1), k.m[e.i].toFixed(1), e.x.toFixed(1), e.s.toFixed(1), ...q, 'arsip'].join() };
    }),
    ...hasil.liveGempa.map((e) => {
      const m = mekanismeDariLive(e.ev.mt);
      const q = m ? [m.np1, m.np2].flatMap((p) => [p.strike, p.dip, p.rake].map((v) => v.toFixed(0))) : Array(6).fill('');
      const tMs = e.ev.ts * 1000;
      return { t: tMs, line: [String(e.ev.id || ''), new Date(tMs).toISOString().slice(0, 16), e.ev.lon.toFixed(3), e.ev.lat.toFixed(3), e.ev.depth.toFixed(1), e.ev.mag.toFixed(1), e.x.toFixed(1), e.s.toFixed(1), ...q, 'live'].join() };
    })
  ].sort((a, b) => a.t - b.t);
  return 'id,waktu_utc,lon,lat,kedalaman_km,mag,jarak_km,simpangan_km,np1_strike,np1_dip,np1_rake,np2_strike,np2_dip,np2_rake,sumber\n' + rows.map((r) => r.line).join('\n');
}

// ---------- tema ----------
window.addEventListener('quake-theme-change', (e) => {
  const next = e.detail?.theme === 'light' ? 'light' : 'dark';
  if (next === temaAktif) return;
  temaAktif = next;
  peta?.setTema(temaAktif);
  ulang();
});

// ---------- pasang ----------
function pasang() {
  $('prasetel').replaceChildren(...PRASETEL.map((p, i) => {
    const b = el('button');
    b.type = 'button';
    b.append(el('span', dua(i + 1), 'p-idx'), document.createTextNode(p.nama));
    b.onclick = () => pakai(i);
    return b;
  }));
  peta = buatPeta($('peta'), { ...D, tema: temaAktif, diGaris: (B, B2) => ubah({ B, B2, prasetel: -1 }), diKetuk: (e) => ubah({ bintang: e.live ? { live: e.live } : { i: e.i } }) });
  $('besar').onclick = () => peta.perbesar(1.6); $('kecil').onclick = () => peta.perbesar(1 / 1.6); $('pas').onclick = () => peta.pas(hasil.garis, S.lebar);
  const baru = $('baru'), petunjuk = $('petunjuk'), biasa = petunjuk.textContent; let menunggu = false;
  baru.onclick = () => { if (menunggu) { menunggu = false; peta.batalTaruh(); petunjuk.textContent = biasa; baru.textContent = 'Garis baru'; return; } menunggu = true; baru.textContent = 'Batal'; peta.mulaiTaruh((n) => { petunjuk.textContent = n === 0 ? 'Ketuk peta untuk titik B.' : n === 1 ? 'Sekarang ketuk titik B′.' : biasa; if (n === 2) { menunggu = false; baru.textContent = 'Garis baru'; } }); };
  $('balik').onclick = () => ubah({ B: S.B2, B2: S.B, prasetel: -1 });
  for (const id of ['lebar', 'mmin', 'nbola']) $(id).oninput = (e) => ubah({ [id]: +e.target.value });
  for (const id of ['zmaks', 'sejak']) $(id).onchange = (e) => ubah({ [id]: +e.target.value });
  for (const id of ['pita', 'baku', 'skala']) $(id).onchange = (e) => ubah({ [id]: e.target.checked });
  $('live30').onchange = (e) => {
    const aktif = e.target.checked;
    S = { ...S, live30: aktif };
    if (aktif) muatLive30();
    perbaruiKolofon();
    ulang();
  };
  $('samping').onchange = (e) => ubah({ samping: e.target.value === 'samping' });
  $('penampang').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let m = 18, h = null; for (const [a, b, q, ev] of letak) { const d = Math.hypot(a - x, b - y) - q; if (d < m) { m = d; h = ev; } } if (h) ubah({ bintang: h.live ? { live: h.live } : { i: h.i } }); };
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
