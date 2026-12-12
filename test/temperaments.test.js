// Checks the computed temperaments against published tables (cents from equal, relative to C).
// Run: node test/temperaments.test.js
const T = require('../temperaments.js');
const PUBLISHED = {
  werck3: [0, -9.8, -7.8, -5.9, -9.8, -2.0, -11.7, -3.9, -7.8, -11.7, -3.9, -7.8],
  kirn3: [0, -9.8, -6.8, -5.9, -13.7, -2.0, -9.8, -3.4, -7.8, -10.3, -3.9, -11.7],
  vallotti: [0, -5.9, -3.9, -2.0, -7.8, 2.0, -7.8, -2.0, -3.9, -5.9, 0, -9.8],
  mean4: [0, -24.0, -6.8, 10.3, -13.7, 3.4, -20.5, -3.4, -27.4, -10.3, 6.8, -17.1],
  pyth: [0, 13.7, 3.9, -5.9, 7.8, -2.0, 11.7, 2.0, 15.6, 5.9, -3.9, 9.8],
};
let fails = 0;
for (const [id, pub] of Object.entries(PUBLISHED)) {
  const off = T.byId(id).off, rel = off.map((v) => v - off[0]);
  const worst = Math.max(...rel.map((v, i) => Math.abs(v - pub[i])));
  const ok = worst <= 0.15;
  if (!ok) fails++;
  console.log(id.padEnd(10), ok ? 'ok' : 'FAIL', `(max diff ${worst.toFixed(2)}¢)`);
}
process.exit(fails ? 1 : 0);
