// Garis pantai Natural Earth 1:10 juta (paket npm world-atlas) dipotong ke wilayah Indonesia.
// Pakai: node scripts/bake-section-coast.cjs <folder node_modules berisi world-atlas dan topojson-client> public/data/penampang/pantai.json
const [,, NM, OUT] = process.argv, fs = require('fs'), path = require('path');
const topo = require(path.resolve(NM, 'topojson-client'));
const w = JSON.parse(fs.readFileSync(path.resolve(NM, 'world-atlas/land-10m.json')));
const B = [89, -17, 146, 12], TOL = 0.012;
const f = topo.feature(w, w.objects.land), polys = [];
for (const g of f.features || [f]) { const c = g.geometry; polys.push(...(c.type === 'Polygon' ? [c.coordinates] : c.coordinates)); }
function clip(r) {
  const e = [[0, B[0], 1], [0, B[2], -1], [1, B[1], 1], [1, B[3], -1]];
  for (const [i, v, s] of e) {
    const o = []; const inn = (p) => (p[i] - v) * s >= 0;
    for (let k = 0; k < r.length; k++) {
      const a = r[k], b = r[(k + 1) % r.length], ia = inn(a), ib = inn(b);
      if (ia) o.push(a);
      if (ia !== ib) { const t = (v - a[i]) / (b[i] - a[i]); o.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    r = o; if (!r.length) return r;
  }
  return r;
}
function dp(p) {
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let m = 0, k = -1; const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], L = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) { const d = L ? Math.abs(dy * (p[i][0] - p[a][0]) - dx * (p[i][1] - p[a][1])) / L : Math.hypot(p[i][0] - p[a][0], p[i][1] - p[a][1]); if (d > m) { m = d; k = i; } }
    if (m > TOL) { keep[k] = 1; st.push([a, k], [k, b]); } }
  return p.filter((_, i) => keep[i]);
}
const out = [];
for (const rings of polys) for (const r0 of rings) { let r = clip(r0.slice(0, -1)); if (r.length < 3) continue; r = dp([...r, r[0]]); if (r.length < 4) continue; out.push(r.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)])); }
fs.writeFileSync(OUT, JSON.stringify(out)); console.log(out.length, 'cincin', out.reduce((s, r) => s + r.length, 0), 'titik', fs.statSync(OUT).size);
