# Menyiapkan data penampang dari repo resmi USGS (usgs/slab2 dan usgs/strec).
# Pakai: python3 scripts/bake-section-data.py <folder slab2> <folder strec> public/data/penampang
# Butuh numpy, pandas, dan netCDF4.
import sys, json, glob, os
import numpy as np, pandas as pd, netCDF4 as nc
SLAB2, STREC, OUT = sys.argv[1:4]
W, E, S, N = 92.0, 143.0, -14.0, 9.0
MMIN = 4.5
os.makedirs(OUT, exist_ok=True)

# 1. Katalog gempa + tensor momen
d = pd.read_csv(f'{SLAB2}/0921database/ALL_EQ_090821.csv', low_memory=False)
d.loc[d.lon > 180, 'lon'] -= 360
d = d[d.lon.between(W, E) & d.lat.between(S, N) & (d.mag >= MMIN)].copy()
d['t'] = pd.to_datetime(d.time)
d = d.sort_values('t').drop_duplicates('id_no')
f = lambda v, n: ('%.*f' % (n, v)).rstrip('0').rstrip('.') if n else str(int(v))
with open(f'{OUT}/katalog.csv', 'w') as o:
    o.write('id,waktu_utc,lon,lat,kedalaman_km,mag\n')
    for r in d.itertuples():
        o.write(f"{r.id_no},{r.t.strftime('%Y-%m-%dT%H:%M')},{f(r.lon,3)},{f(r.lat,3)},{f(r.depth,1)},{f(r.mag,1)}\n")
m = d[d.mrr.notna()]
with open(f'{OUT}/mekanisme.csv', 'w') as o:
    o.write('id,sumber,kedalaman_sentroid_km,mrr,mtt,mpp,mrt,mrp,mtp\n')
    for r in m.itertuples():
        k = max(abs(x) for x in (r.mrr, r.mtt, r.mpp, r.mrt, r.mrp, r.mtp))  # orientasi tidak bergantung skala
        o.write(f"{r.id_no},{r.type},{f(r.mdep,1) if r.mdep==r.mdep else ''}," + ','.join('%.4f' % (x / k) for x in (r.mrr, r.mtt, r.mpp, r.mrt, r.mrp, r.mtp)) + '\n')
info = dict(gempa=len(d), mekanisme=len(m), awal=str(d.t.min())[:10], akhir=str(d.t.max())[:10], mmin=MMIN)

# 2. Kisi Slab2: tiap baris = [kolom awal, nilai pertama, selisih, ...] dalam 0,1 km (kedalaman) atau 1 km (ketidakpastian)
def runs(z):
    rows = []
    for row in z:
        ok = np.isfinite(row); out = []; i = 0
        while i < len(row):
            if ok[i]:
                j = i
                while j < len(row) and ok[j]: j += 1
                v = np.rint(row[i:j]).astype(int)
                out.append([i, int(v[0])] + [int(x) for x in np.diff(v)]); i = j
            else: i += 1
        rows.append(out)
    return rows
NAMA = dict(sum='Sunda–Banda', sul='Sulawesi Utara', hal='Halmahera', phi='Filipina', cot='Cotabato', png='Papua Nugini')
slabs = []
for k, nm in NAMA.items():
    a = {}
    for q in ('dep', 'unc'):
        p = glob.glob(f'{STREC}/strec/data/slabs/{k}_slab2_{q}_*.grd')[0]
        g = nc.Dataset(p); x = g['x'][:].data; y = g['y'][:].data; z = np.ma.filled(g['z'][:], np.nan)
        ix = (x > W - 1e-6) & (x < E + 1e-6); iy = (y > S - 1e-6) & (y < N + 1e-6)
        a[q] = (os.path.basename(p), x[ix], y[iy], z[np.ix_(iy, ix)])
    fn, x, y, z = a['dep']; u = a['unc'][3]
    if not np.isfinite(z).any(): continue
    c = np.isfinite(z).any(0).nonzero()[0]; r = np.isfinite(z).any(1).nonzero()[0]
    z = z[r[0]:r[-1]+1, c[0]:c[-1]+1]; u = u[r[0]:r[-1]+1, c[0]:c[-1]+1]
    slabs.append(dict(kode=k, nama=nm, berkas=fn, lon0=round(float(x[c[0]]), 3), lat0=round(float(y[r[0]]), 3), d=0.05, nx=z.shape[1], ny=z.shape[0],
                      dep=runs(-z * 10), du=0.1, unc=runs(u[::2, ::2])))
    print(k, fn, z.shape, np.nanmin(z), np.nanmax(z), 'unc', np.nanmin(u), np.nanmax(u), 'nan unc di dep', (np.isfinite(z) & ~np.isfinite(u)).sum())
json.dump(slabs, open(f'{OUT}/slab2.json', 'w'), separators=(',', ':'), ensure_ascii=False)

# 3. Topografi/batimetri (GEBCO satu menit yang dirata USGS ke 10 menit busur)
g = nc.Dataset(f'{SLAB2}/misc/bathymetry/gebco5x5.grd'); x = g['x'][:].data; y = g['y'][:].data
ix = np.where((x >= W - .2) & (x <= E + .2))[0]; iy = np.where((y >= S - .2) & (y <= N + .2))[0]
z = np.ma.filled(g['z'][iy, :][:, ix], np.nan)
json.dump(dict(lon0=float(x[ix[0]]), lat0=float(y[iy[0]]), d=float(x[1] - x[0]), nx=len(ix), ny=len(iy), z=[[int(round(v)) for v in r] for r in z]), open(f'{OUT}/topografi.json', 'w'), separators=(',', ':'))

# 4. Palung (batas lempeng) USGS
t = pd.read_csv(f'{SLAB2}/misc/trenches/trenches_usgs_2017.csv')
t.loc[t.lon > 180, 'lon'] -= 360
L = []
for k in t.slab.unique():
    q = t[(t.slab == k) & t.lon.between(W - 2, E + 2) & t.lat.between(S - 2, N + 2)]
    if len(q) < 2 or k in ('exp', 'izu', 'jap'): continue
    p = q[['lon', 'lat']].values; seg = [p[0]]
    for a, b in zip(p, p[1:]):
        if np.hypot(*(a - b)) > 1.0:
            if len(seg) > 1: L.append((k, seg))
            seg = []
        seg.append(b)
    if len(seg) > 1: L.append((k, seg))
json.dump([dict(kode=k, titik=[[round(float(a), 3), round(float(b), 3)] for a, b in s]) for k, s in L], open(f'{OUT}/palung.json', 'w'), separators=(',', ':'))
print([(k, len(s)) for k, s in L])
print(info)
