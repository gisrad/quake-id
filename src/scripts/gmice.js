/**
 * Regime-differentiated empirical local shake estimator (pure ESM, zero dependencies).
 * Combines simple tectonic-regime PGA attenuation (Gal = cm/s^2) with the
 * Worden et al. (2012, BSSA) bilinear PGA-to-MMI conversion.
 *
 * NOTE: Intercepts are calibrated for rock-to-stiff-soil Indonesian benchmarks
 * (consistent with Fukushima & Tanaka 1990 / Zhao et al. 2006 magnitudes) and
 * use Worden's PGA-only bilinear relation without double-counting M/R terms.
 */

const VALID_REGIMES = new Set(['crustal', 'megathrust', 'intraslab']);

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const MMI_LABELS_ID = [
  '',
  'Tidak terasa',
  'Lemah (dirasakan sedikit orang)',
  'Lemah (terasa di dalam rumah)',
  'Ringan (jendela bergetar)',
  'Sedang (dirasakan hampir semua orang)',
  'Kuat (plester tipis mungkin retak)',
  'Sangat kuat (kerusakan ringan)',
  'Parah (kerusakan sedang)',
  'Hebat (kerusakan berat)',
  'Ekstrem (hancur sebagian besar)',
];

const DISCLAIMER =
  'Estimasi empiris kasar (GMPE/Worden 2012) — bukan pengukuran seismograf atau info resmi BMKG.';

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function toBand(mmi) {
  const lo = Math.max(1, Math.min(10, Math.floor(mmi)));
  const hi = Math.max(lo, Math.min(10, Math.ceil(mmi)));
  if (lo === hi) return ROMAN[lo];
  return `${ROMAN[lo]}–${ROMAN[hi]}`;
}

/**
 * Estimate local Peak Ground Acceleration (Gal) and Modified Mercalli Intensity (MMI).
 *
 * @param {{ mag: number, depthKm: number, epiDistKm: number, regime?: 'crustal' | 'megathrust' | 'intraslab' }} input
 */
export function estimateLocalShake({ mag, depthKm, epiDistKm, regime = 'crustal' }) {
  const m = Number.isFinite(Number(mag)) ? Number(mag) : 0;
  const dKm = Math.max(1, Number.isFinite(Number(depthKm)) ? Number(depthKm) : 10);
  const eKm = Math.max(0, Number.isFinite(Number(epiDistKm)) ? Number(epiDistKm) : 0);
  const regimeUsed = VALID_REGIMES.has(regime) ? regime : 'crustal';

  const hypDistKm = Math.hypot(eKm, dKm);

  let logPga;
  if (regimeUsed === 'megathrust') {
    const rEff = Math.hypot(hypDistKm, 12.0);
    logPga = 0.56 * m - 1.18 * Math.log10(rEff) - 0.002 * rEff + 0.68;
  } else if (regimeUsed === 'intraslab') {
    const rEff = Math.hypot(hypDistKm, 15.0);
    logPga = 0.58 * m - 1.12 * Math.log10(rEff) - 0.0014 * rEff + 0.0025 * Math.min(dKm, 250) + 0.15;
  } else {
    const rEff = Math.hypot(hypDistKm, 6.0);
    logPga = 0.62 * m - 1.38 * Math.log10(rEff) - 0.0032 * rEff + 0.05;
  }

  const pgaGal = clamp(Math.pow(10, logPga), 0.05, 2500);
  const logPgaClamped = Math.log10(pgaGal);

  // Worden et al. (2012) bilinear PGA (cm/s^2) -> MMI relation (t1 = 1.57)
  const rawMmi = logPgaClamped <= 1.57 ? 1.78 + 1.55 * logPgaClamped : -1.6 + 3.7 * logPgaClamped;
  const mmi = clamp(rawMmi, 1.0, 10.0);
  const rounded = Math.round(mmi);

  return {
    hypDistKm,
    pgaGal,
    mmi,
    mmiRoman: ROMAN[rounded] || 'I',
    mmiBand: toBand(mmi),
    labelId: MMI_LABELS_ID[rounded] || MMI_LABELS_ID[1],
    regimeUsed,
    disclaimer: DISCLAIMER,
  };
}
