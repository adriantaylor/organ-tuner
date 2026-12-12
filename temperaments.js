/*
 * Historical temperaments, built from their definitions (how much each fifth
 * of the circle is narrowed) rather than from copied tables.
 * Result: cents offset of each note C..B from equal temperament, with a = 0.
 */
(function (root) {
  'use strict';
  const PURE_FIFTH = 1200 * Math.log2(3 / 2); // 701.955
  const PC = 1200 * Math.log2(531441 / 524288); // Pythagorean comma 23.46
  const SC = 1200 * Math.log2(81 / 80); // syntonic comma 21.51
  const SCHISMA = PC - SC; // 1.95

  // chain of fifths starting from pitch class `start`; t[i] = change (cents) to the
  // i-th fifth (negative = narrowed). The 12th fifth absorbs whatever is left (the wolf, if any).
  function build(start, t) {
    const off = new Array(12).fill(0);
    let p = 0;
    off[start] = 0;
    for (let i = 0; i < 11; i++) {
      p += PURE_FIFTH + (t[i] || 0);
      const pc = (start + 7 * (i + 1)) % 12;
      const semis = ((pc - start) + 12) % 12;
      let d = (p - 100 * semis) % 1200;
      d = ((d + 1800) % 1200) - 600;
      off[pc] = d;
    }
    const a = off[9];
    return off.map((v) => Math.round((v - a) * 100) / 100);
  }
  const C = 0, Eb = 3;
  const q = (frac, n, at) => { const t = new Array(11).fill(0); (at || [...Array(n).keys()]).forEach((i) => (t[i] = -frac)); return t; };

  // fifths from C: 0 C-G, 1 G-D, 2 D-A, 3 A-E, 4 E-B, 5 B-F♯, 6 F♯-C♯, 7 C♯-G♯, 8 G♯-D♯, 9 D♯-B♭, 10 B♭-F
  const LIST = [
    { id: 'equal', name: 'Equal temperament', note: 'All fifths 1/12 Pythagorean comma narrow.', off: new Array(12).fill(0) },
    { id: 'vallotti', name: 'Vallotti', note: 'F–C–G–D–A–E–B 1/6 Pythagorean comma narrow, the rest pure.', off: build(C, q(PC / 6, 5)) },
    { id: 'young2', name: 'Young II (1799)', note: 'C–G–D–A–E–B–F♯ 1/6 Pythagorean comma narrow, the rest pure.', off: build(C, q(PC / 6, 6)) },
    { id: 'werck3', name: 'Werckmeister III', note: 'C–G–D–A and B–F♯ 1/4 Pythagorean comma narrow, the rest pure.', off: build(C, q(PC / 4, 0, [0, 1, 2, 5])) },
    { id: 'kirn3', name: 'Kirnberger III', note: 'C–G–D–A–E 1/4 syntonic comma narrow, F♯–C♯ a schisma narrow, the rest pure.',
      off: build(C, (() => { const t = q(SC / 4, 4); t[6] = -SCHISMA; return t; })()) },
    { id: 'kellner', name: 'Kellner (1977)', note: 'C–G–D–A–E and B–F♯ 1/5 Pythagorean comma narrow, the rest pure.', off: build(C, q(PC / 5, 0, [0, 1, 2, 3, 5])) },
    { id: 'mean6', name: '1/6-comma meantone', note: 'All fifths E♭…G♯ 1/6 syntonic comma narrow; wolf G♯–E♭.', off: build(Eb, q(SC / 6, 11)) },
    { id: 'mean4', name: '1/4-comma meantone', note: 'All fifths E♭…G♯ 1/4 syntonic comma narrow (pure major thirds); wolf G♯–E♭.', off: build(Eb, q(SC / 4, 11)) },
    { id: 'pyth', name: 'Pythagorean', note: 'All fifths E♭…G♯ pure; wolf G♯–E♭.', off: build(Eb, new Array(11).fill(0)) },
  ];

  const api = { LIST, byId: (id) => LIST.find((t) => t.id === id), build, PC, SC };
  root.Temperaments = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
