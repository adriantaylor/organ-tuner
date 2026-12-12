// Synthetic organ-pipe tests for pitch.js.  Run: node test/pitch.test.js
const P = require('../pitch.js');

const SR = 48000;
let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

// harmonic amplitude profiles
const PROFILES = {
  principal: [1, 0.7, 0.45, 0.3, 0.2, 0.14, 0.1, 0.07],
  stopped: [1, 0.03, 0.4, 0.02, 0.15, 0.01, 0.06, 0.01], // gedackt: odd partials
  weakFund: [0.05, 1, 0.8, 0.6, 0.4, 0.3, 0.2, 0.15], // 16' on a phone mic
  flute: [1, 0.15, 0.05, 0.02],
};

function tone(f, n, profile, noise) {
  const x = new Float32Array(n);
  const ph = profile.map(() => rand() * 2 * Math.PI);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0;
    for (let h = 0; h < profile.length; h++) {
      if ((h + 1) * f > SR / 2.2) break;
      v += profile[h] * Math.sin(2 * Math.PI * (h + 1) * f * t + ph[h]);
    }
    x[i] = 0.1 * v * (1 + 0.01 * Math.sin(2 * Math.PI * 5 * t)) + noise * gauss();
  }
  return x;
}

let fails = 0;
const row = (...a) => console.log(a.map((s) => String(s).padEnd(11)).join(''));
row('f target', 'profile', 'true ¢', 'rough Hz', 'fine ¢', 'error ¢', 'harmonics');
const cases = [
  [16.35, 'weakFund'], [32.7, 'weakFund'], [32.7, 'stopped'], [65.4, 'principal'],
  [130.8, 'stopped'], [261.6, 'principal'], [523.3, 'flute'], [1046.5, 'principal'],
  [2093, 'flute'], [4186, 'flute'], [6279, 'flute'], [8372, 'flute'],
];
for (const [ft, prof] of cases) {
  for (const dev of [-23.4, 0, 7.3]) {
    const f = ft * Math.pow(2, dev / 1200);
    const x = tone(f, 40000, PROFILES[prof], 0.01);
    const N = P.windowFor(ft, SR);
    const r = P.roughPitch(x.subarray(x.length - 8192), SR, { gate: 0.001 });
    const roughC = 1200 * Math.log2(r.freq / f);
    const m = P.fineMeasure(x.subarray(x.length - N), SR, ft, {});
    const err = m ? m.cents - dev : NaN;
    const roughOk = ft < 20 || Math.abs(roughC) < 40;
    const bad = !m || !roughOk || Math.abs(err) > 0.3;
    if (bad) fails++;
    row(ft, prof, dev, r.freq.toFixed(2), m ? m.cents.toFixed(2) : '-', isNaN(err) ? '-' : err.toFixed(3),
      (m ? m.harmonics.join(',') : '') + (bad ? '  <-- FAIL' : ''));
  }
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
