/*
 * Pitch analysis for the organ tuner.
 *
 * Two stages:
 *  1. roughPitch()  - McLeod Pitch Method (normalised autocorrelation). Finds the
 *                     period of the waveform, so it still works when a 16' pipe's
 *                     fundamental is barely picked up by a phone microphone.
 *  2. fineMeasure() - given a target frequency, finds the exact peak of each
 *                     harmonic in a zero-padded spectrum and combines them.
 *                     Organ pipes are phase-locked, so their partials are exactly
 *                     harmonic: averaging them gives sub-cent precision across
 *                     the whole 32'..1' range.
 */
(function (root) {
  'use strict';

  // ---------- FFT (iterative radix-2, in place) ----------
  const fftTables = new Map();
  function tables(n) {
    let t = fftTables.get(n);
    if (t) return t;
    const rev = new Uint32Array(n);
    const bits = Math.log2(n) | 0;
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    const half = n >> 1;
    const cos = new Float64Array(half), sin = new Float64Array(half);
    for (let i = 0; i < half; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    t = { rev, cos, sin };
    fftTables.set(n, t);
    return t;
  }

  function fft(re, im) {
    const n = re.length;
    const { rev, cos, sin } = tables(n);
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const c = cos[k], s = sin[k];
          const tr = re[b] * c + im[b] * s;
          const ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  }

  function nextPow2(n) { let p = 1; while (p < n) p <<= 1; return p; }

  // reusable scratch buffers keyed by size
  const scratch = new Map();
  function buf(name, n) {
    const key = name + n;
    let b = scratch.get(key);
    if (!b) { b = new Float64Array(n); scratch.set(key, b); }
    return b;
  }

  function rmsOf(x) {
    let s = 0, m = 0;
    for (let i = 0; i < x.length; i++) m += x[i];
    m /= x.length;
    for (let i = 0; i < x.length; i++) { const d = x[i] - m; s += d * d; }
    return Math.sqrt(s / x.length);
  }

  // ---------- Stage 1: McLeod Pitch Method ----------
  function roughPitch(x, sr, opts) {
    opts = opts || {};
    const minF = opts.minF || 15, maxF = opts.maxF || 19000;
    const n = x.length;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[i];
    mean /= n;
    const xs = buf('rx', n);
    let e = 0;
    for (let i = 0; i < n; i++) { const v = x[i] - mean; xs[i] = v; e += v * v; }
    const rms = Math.sqrt(e / n);
    if (rms < (opts.gate || 0)) return { freq: 0, clarity: 0, rms };

    const size = nextPow2(2 * n);
    const re = buf('rre', size), im = buf('rim', size);
    re.fill(0); im.fill(0);
    re.set(xs);
    fft(re, im);
    for (let i = 0; i < size; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    fft(re, im); // power spectrum is real & symmetric -> forward FFT == inverse * size

    const maxLag = Math.min(Math.floor(sr / minF), n - 32);
    const minLag = Math.max(2, Math.floor(sr / maxF));
    const nsdf = buf('nsdf', maxLag + 2);
    let m = 2 * e;
    nsdf[0] = 1;
    for (let t = 1; t <= maxLag + 1; t++) {
      m -= xs[t - 1] * xs[t - 1] + xs[n - t] * xs[n - t];
      nsdf[t] = m > 1e-12 ? (2 * re[t] / size) / m : 0;
    }

    const maxima = [];
    let pos = false, bestT = -1, bestV = -Infinity;
    for (let t = 1; t <= maxLag; t++) {
      const v = nsdf[t];
      if (!pos && v > 0 && nsdf[t - 1] <= 0) { pos = true; bestT = -1; bestV = -Infinity; }
      else if (pos && v <= 0) { pos = false; if (bestT > 0) maxima.push(bestT); }
      if (pos && v > bestV) { bestV = v; bestT = t; }
    }
    if (pos && bestT > 0 && bestT < maxLag) maxima.push(bestT);

    // Interpolate every peak: for high pipes the period is only a few samples long,
    // and the raw sampled peak height badly understates the true one.
    const peaks = [];
    let gmax = 0;
    for (const t of maxima) {
      if (t < minLag) continue;
      const a = nsdf[t - 1], b = nsdf[t], c = nsdf[t + 1];
      const den = a - 2 * b + c;
      const d = den !== 0 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / den)) : 0;
      const v = b - 0.25 * (a - c) * d;
      peaks.push({ tau: t + d, v });
      if (v > gmax) gmax = v;
    }
    if (gmax <= 0) return { freq: 0, clarity: 0, rms };
    const thr = (opts.k || 0.9) * gmax;
    // short lags: the sampled nsdf peak is less reliable, so accept a lower height
    const pk = peaks.find((p) => p.v >= (p.tau < 30 ? 0.85 * thr : thr));
    let tau = pk.tau;

    // Short periods: parabolic interpolation is coarse, so refine from a later
    // multiple of the period (n*T is measured n times more precisely).
    if (tau < 40) {
      const mult = Math.floor(Math.min(maxLag - 2, 400) / tau);
      if (mult >= 2) {
        const want = tau * mult;
        let t0 = Math.round(want);
        for (let t = Math.max(1, t0 - 2); t <= Math.min(maxLag, t0 + 2); t++) if (nsdf[t] > nsdf[t0]) t0 = t;
        const a = nsdf[t0 - 1], b = nsdf[t0], c = nsdf[t0 + 1];
        const den = a - 2 * b + c;
        const d = den !== 0 ? (0.5 * (a - c)) / den : 0;
        if (b > 0.5 * pk.v && Math.abs(d) <= 1) tau = (t0 + d) / mult;
      }
    }
    return { freq: sr / tau, clarity: pk.v, rms };
  }

  // ---------- Stage 2: harmonic peak refinement ----------
  const hannCache = new Map();
  function hann(n) {
    let w = hannCache.get(n);
    if (!w) {
      w = new Float64Array(n);
      for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
      hannCache.set(n, w);
    }
    return w;
  }

  /**
   * Measure deviation (cents) of the sounding pitch from fTarget.
   * Searches +/- searchCents around each harmonic of fTarget.
   */
  function fineMeasure(x, sr, fTarget, opts) {
    opts = opts || {};
    const searchC = opts.searchCents || 60;
    const maxH = opts.maxHarmonics || 8;
    const n = x.length;
    const P = nextPow2(n) * 4; // 4x zero padding
    const re = buf('fre', P), im = buf('fim', P);
    re.fill(0); im.fill(0);
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[i];
    mean /= n;
    const w = hann(n);
    for (let i = 0; i < n; i++) re[i] = (x[i] - mean) * w[i];
    fft(re, im);
    const binHz = sr / P;
    const mag = (k) => Math.hypot(re[k], im[k]);

    const H = Math.max(1, Math.min(maxH, Math.floor((0.45 * sr) / fTarget), Math.floor(12000 / fTarget)));
    const res = [];
    let maxAmp = 0;
    const r = Math.pow(2, searchC / 1200);
    for (let h = 1; h <= H; h++) {
      const fc = h * fTarget;
      const kc = fc / binHz;
      let kLo = Math.floor(fc / r / binHz), kHi = Math.ceil((fc * r) / binHz);
      kLo = Math.max(2, Math.min(kLo, Math.floor(kc) - 3));
      kHi = Math.min(P / 2 - 2, Math.max(kHi, Math.ceil(kc) + 3));
      if (kHi <= kLo + 2) continue;
      let kMax = kLo, vMax = -1;
      for (let k = kLo; k <= kHi; k++) {
        const v = mag(k);
        if (v > vMax) { vMax = v; kMax = k; }
      }
      const vl = mag(kMax - 1), vr = mag(kMax + 1);
      if (vl > vMax || vr > vMax) continue; // edge, not a true peak
      // noise floor: median magnitude across the gap between neighbouring harmonics
      const span = Math.max(8, Math.floor((0.45 * fTarget) / binHz));
      const fLo = Math.max(2, Math.round(kc - span)), fHi = Math.min(P / 2 - 2, Math.round(kc + span));
      const stride = Math.max(1, Math.floor((fHi - fLo) / 300));
      const fl = [];
      for (let k = fLo; k <= fHi; k += stride) fl.push(mag(k));
      fl.sort((p, q) => p - q);
      const floor = fl[fl.length >> 1] + 1e-12;
      const a = Math.log(vl + 1e-30), b = Math.log(vMax), c = Math.log(vr + 1e-30);
      const den = a - 2 * b + c;
      const d = den !== 0 ? (0.5 * (a - c)) / den : 0;
      const fPk = (kMax + d) * binHz;
      const amp = Math.exp(b - 0.25 * (a - c) * d);
      res.push({ h, cents: 1200 * Math.log2(fPk / fc), amp, snr: amp / floor });
      if (amp > maxAmp) maxAmp = amp;
    }
    const used = res.filter((p) => p.amp >= 0.02 * maxAmp && p.snr > 4);
    if (!used.length) return null;
    let sw = 0, sc = 0;
    for (const p of used) { const wt = (p.amp * p.h) ** 2; sw += wt; sc += wt * p.cents; }
    const cents = sc / sw;
    let sv = 0;
    for (const p of used) { const wt = (p.amp * p.h) ** 2; sv += wt * (p.cents - cents) ** 2; }
    return {
      cents,
      freq: fTarget * Math.pow(2, cents / 1200),
      spread: Math.sqrt(sv / sw),
      harmonics: used.map((p) => p.h),
      amp: maxAmp,
    };
  }

  /** Pick an analysis window length (samples) suitable for a target frequency. */
  function windowFor(fTarget, sr) {
    return fTarget < 40 ? 32768 : fTarget < 150 ? 16384 : 8192;
  }

  const api = { fft, roughPitch, fineMeasure, windowFor, rmsOf, nextPow2 };
  root.OrganPitch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
