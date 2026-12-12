(() => {
  'use strict';
  const OP = window.OrganPitch;
  const $ = (id) => document.getElementById(id);
  const log2 = Math.log2;
  const centsOf = (f, ref) => 1200 * log2(f / ref);

  // ---------------- constants ----------------
  const FOOTAGES = [
    { label: '32′', r: 0.25 }, { label: '16′', r: 0.5 }, { label: '8′', r: 1 },
    { label: '4′', r: 2 }, { label: '2′', r: 4 }, { label: '1′', r: 8 },
  ];
  const MUTATIONS = [
    { label: '10⅔′', r: 0.75 }, { label: '5⅓′', r: 1.5 }, { label: '3⅕′', r: 2.5 },
    { label: '2⅔′', r: 3 }, { label: '1⅗′', r: 5 }, { label: '1⅓′', r: 6 },
  ];
  const ALL_FEET = FOOTAGES.concat(MUTATIONS);
  const KEY_LO = 24, KEY_HI = 108; // generous; a 61-note manual is 36..96
  const PCN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];

  // ---------------- persistence ----------------
  const store = {
    load(k, d) { try { const v = localStorage.getItem('ot.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    save(k, v) { try { localStorage.setItem('ot.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
  };
  const settings = Object.assign(
    { names: 'helmholtz', temp: 'calibrated', gateDb: -60, foot: '8′', mode: 'auto', zoom: 50, lockKey: 60,
      detune: 'off', beats: 4, mutTune: 'pure' },
    store.load('settings', {}));
  const saveSettings = () => store.save('settings', settings);
  let cals = store.load('cals', []);
  let activeId = store.load('active', null);

  // ---------------- note names ----------------
  function keyName(m, conv) {
    conv = conv || settings.names;
    const pc = ((m % 12) + 12) % 12, oct = Math.floor(m / 12) - 1, n = PCN[pc];
    if (conv === 'c4') return n + oct;
    if (conv === 'c3') return n + (oct - 1);
    if (oct <= 2) return n[0].repeat(3 - oct) + n.slice(1); // C, CC, CCC
    return n.toLowerCase() + '′'.repeat(oct - 3);              // c, c′, c″…
  }
  function nearestNoteName(f) {
    const m = Math.round(69 + 12 * log2(f / 440));
    return keyName(m, settings.names === 'helmholtz' ? 'helmholtz' : settings.names);
  }

  // ---------------- calibration model ----------------
  // cal = { id, name, date, k0 (lowest key, 60=c′), f4: [13 sounding freqs on the 4′ or null] }
  function deriveModel(cal) {
    const flat = { A: 440, Aeq: 440, off: new Array(12).fill(0), cal: null, maxDev: 0, e: null };
    if (!cal) return flat;
    const e = new Array(12).fill(null), n = new Array(12).fill(0);
    for (let i = 0; i <= 12; i++) {
      const f = cal.f4[i];
      if (!f) continue;
      const k = cal.k0 + i, pc = k % 12;
      const c = centsOf(f / 2, 440 * Math.pow(2, (k - 69) / 12)); // 4′ sounds an octave above 8′
      e[pc] = (e[pc] || 0) * n[pc] / (n[pc] + 1) + c / (n[pc] + 1);
      n[pc]++;
    }
    const have = e.filter((v) => v != null);
    if (!have.length) return flat;
    const meanE = have.reduce((a, b) => a + b, 0) / have.length;
    const eA = e[9] != null ? e[9] : meanE;
    const off = e.map((v) => (v == null ? meanE - eA : v - eA));
    const meanOff = meanE - eA;
    const maxDev = Math.max(...off.map((o) => Math.abs(o - meanOff)));
    return { A: 440 * Math.pow(2, eA / 1200), Aeq: 440 * Math.pow(2, meanE / 1200), off, cal, maxDev, e };
  }
  let model = deriveModel(cals.find((c) => c.id === activeId));

  // Fit a temperament to the calibration: the overall pitch shift that best matches the
  // 4′ Principal notes captured, and how far (rms cents) the 4′ is from that temperament.
  function fitTemperament(M, pre) {
    if (!M.e) return { shift: 0, rms: null };
    const d = [];
    M.e.forEach((v, i) => { if (v != null) d.push(v - pre[i]); });
    if (!d.length) return { shift: 0, rms: null };
    const shift = d.reduce((a, b) => a + b, 0) / d.length;
    const rms = Math.sqrt(d.reduce((a, b) => a + (b - shift) ** 2, 0) / d.length);
    return { shift, rms };
  }
  function closestTemperament(M) {
    let best = null;
    for (const t of Temperaments.LIST) {
      const f = fitTemperament(M, t.off);
      if (f.rms != null && (!best || f.rms < best.rms)) best = { t, rms: f.rms };
    }
    return best;
  }

  // The reference in use: a′ and per-note offsets (cents from equal temperament, a′ = 0)
  let tuningCache = null;
  function tuning() {
    const key = (model.cal ? model.cal.id : '-') + '|' + settings.temp;
    if (tuningCache && tuningCache.key === key) return tuningCache;
    let A, off, name;
    const pre = Temperaments.byId(settings.temp);
    if (settings.temp === 'calibrated' && model.cal) {
      A = model.A; off = model.off; name = 'calibrated temperament';
    } else {
      const t = pre || Temperaments.byId('equal');
      const f = fitTemperament(model, t.off);
      A = 440 * Math.pow(2, f.shift / 1200); off = t.off; name = t.name;
    }
    tuningCache = { key, A, off, name };
    return tuningCache;
  }

  // pitch of key k at 8′
  function base8(k) {
    const T = tuning();
    return T.A * Math.pow(2, (k - 69) / 12 + T.off[((k % 12) + 12) % 12] / 1200);
  }
  const isMutation = (r) => !Number.isInteger(log2(r));
  // the "straight" pitch for this rank: octaves pure; mutations pure or tempered
  function unisonFreq(k, r) {
    if (!isMutation(r) || settings.mutTune === 'pure') return base8(k) * r;
    return base8(k + Math.round(12 * log2(r))); // the tempered note it sounds (2⅔′ on c → g″)
  }
  // celeste: a fixed number of beats/s sharp of the unison; angelica: flat
  function detuneHz() {
    const d = settings.detune;
    return d === 'celeste' ? settings.beats : d === 'angelica' ? -settings.beats : 0;
  }
  function targetFreq(k, r) {
    const u = unisonFreq(k, r);
    return Math.max(u * 0.5, u + detuneHz());
  }

  // ---------------- audio ----------------
  let ctx = null, analyser = null, timeBuf = null, sr = 48000, level = 0;
  let wakeLock = null;
  async function keepAwake() {
    try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ }
  }
  async function startAudio() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 32768;
    analyser.smoothingTimeConstant = 0;
    src.connect(analyser);
    sr = ctx.sampleRate;
    timeBuf = new Float32Array(analyser.fftSize);
    keepAwake();
    setInterval(analyse, 60);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { keepAwake(); if (ctx) ctx.resume(); }
  });

  function analyse() {
    analyser.getFloatTimeDomainData(timeBuf);
    const gate = Math.pow(10, settings.gateDb / 20);
    const rough = OP.roughPitch(timeBuf.subarray(timeBuf.length - 8192), sr, { gate });
    level = rough.rms;
    rough.valid = rough.freq > 0 && rough.clarity > 0.55;
    const now = performance.now();
    if (calState.running) calibrationFrame(rough, now);
    else tunerFrame(rough, now);
  }

  function measureAt(fT) {
    const N = OP.windowFor(fT, sr);
    return OP.fineMeasure(timeBuf.subarray(timeBuf.length - N), sr, fT, {});
  }

  // ---------------- tuner ----------------
  const disp = { key: null, ft: 0, cents: null, sm: null, freq: 0, wayOff: false, lastT: 0, spread: 0 };
  let autoKey = null;
  const currentFoot = () => ALL_FEET.find((f) => f.label === settings.foot) || FOOTAGES[2];

  function pickKey(f, r) {
    if (autoKey != null && Math.abs(centsOf(f, targetFreq(autoKey, r))) < 62) return autoKey; // hysteresis
    const kf = Math.round(69 + 12 * log2(f / (model.A * r)));
    let best = null, bestC = Infinity;
    for (let k = kf - 2; k <= kf + 2; k++) { // ±2: a celeste in the bass can be detuned by a semitone
      if (k < KEY_LO || k > KEY_HI) continue;
      const c = centsOf(f, targetFreq(k, r));
      if (Math.abs(c) < Math.abs(bestC)) { bestC = c; best = k; }
    }
    autoKey = best;
    return best;
  }

  function tunerFrame(rough, now) {
    const foot = currentFoot();
    let key = settings.mode === 'lock' ? settings.lockKey : (rough.valid ? pickKey(rough.freq, foot.r) : null);
    if (key == null || !rough.valid) {
      if (settings.mode === 'lock') { disp.key = key; disp.ft = targetFreq(key, foot.r); }
      return; // keep showing last reading; draw() fades it out
    }
    const ft = targetFreq(key, foot.r);
    let c = centsOf(rough.freq, ft), wayOff = false, freq = rough.freq, spread = 0;
    if (settings.mode === 'lock') {
      const red = ((c % 1200) + 1800) % 1200 - 600; // forgive octave errors of the rough detector
      if (Math.abs(red) > 55) { c = red; wayOff = true; }
    }
    if (!wayOff) {
      const m = measureAt(ft);
      if (!m) return;
      c = m.cents; freq = m.freq; spread = m.spread;
    }
    if (disp.key !== key || disp.wayOff !== wayOff || now - disp.lastT > 600) disp.sm = c;
    else disp.sm += 0.35 * (c - disp.sm);
    Object.assign(disp, { key, ft, cents: c, freq, wayOff, lastT: now, spread });
  }

  // ---------------- drawing ----------------
  const meter = $('meter'), strobe = $('strobe');
  let strobePhase = 0, lastDraw = performance.now();

  function fitCanvas(cv) {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight || +cv.getAttribute('height');
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const COL = {};
  function cls(c) { const a = Math.abs(c); return a < 1 ? 'inTune' : a < 5 ? 'near' : 'off'; }

  function drawMeter(active) {
    const { g, w, h } = fitCanvas(meter);
    g.clearRect(0, 0, w, h);
    const Z = settings.zoom, pad = 18, x0 = pad, x1 = w - pad, cy = h * 0.55;
    const X = (c) => x0 + ((Math.max(-Z, Math.min(Z, c)) + Z) / (2 * Z)) * (x1 - x0);
    // in-tune band (±1¢)
    g.fillStyle = 'rgba(79,209,122,0.18)';
    g.fillRect(X(-1), cy - 46, X(1) - X(-1), 92);
    // ticks
    const step = Z === 50 ? 5 : 1;
    g.textAlign = 'center'; g.font = '12px system-ui, sans-serif';
    for (let c = -Z; c <= Z; c += step) {
      const major = Z === 50 ? c % 10 === 0 : c % 5 === 0;
      g.strokeStyle = c === 0 ? COL.gold : major ? '#77746c' : '#45433f';
      g.lineWidth = c === 0 ? 3 : major ? 2 : 1;
      const len = c === 0 ? 40 : major ? 22 : 12;
      g.beginPath(); g.moveTo(X(c), cy - len); g.lineTo(X(c), cy + len * 0.35); g.stroke();
      if (major && c !== 0) { g.fillStyle = '#77746c'; g.fillText(Math.abs(c), X(c), cy + 30); }
    }
    g.fillStyle = COL.dim; g.font = '600 18px system-ui, sans-serif';
    g.fillText('♭', x0 + 4, cy - 30); g.fillText('♯', x1 - 4, cy - 30);
    if (!active) return;
    const c = disp.sm, x = X(c);
    const col = Math.abs(c) < 1 ? COL.good : Math.abs(c) < 5 ? COL.warn : COL.bad;
    g.fillStyle = col; g.strokeStyle = col;
    g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, cy - 52); g.lineTo(x, cy + 14); g.stroke();
    g.beginPath(); g.moveTo(x - 10, cy - 62); g.lineTo(x + 10, cy - 62); g.lineTo(x, cy - 48); g.closePath(); g.fill();
    if (Math.abs(c) > Z) { // off-scale arrow
      g.font = '700 22px system-ui'; g.fillText(c > 0 ? '▶' : '◀', c > 0 ? x1 - 2 : x0 + 2, cy + 8);
    }
  }

  function drawStrobe(active, dt) {
    const { g, w, h } = fitCanvas(strobe);
    g.fillStyle = '#0c0d0f'; g.fillRect(0, 0, w, h);
    const c = active && !disp.wayOff ? disp.sm : 0;
    // band speed proportional to the error: a real strobe drifts slowly near pitch and stops when exact
    const v = Math.max(-400, Math.min(400, c * 14)); // px/s
    if (active) strobePhase += v * dt;
    const inTune = active && Math.abs(c) < 1;
    const col = !active ? '#2a2c30' : inTune ? COL.good : COL.gold;
    const rows = [{ y: 4, hh: h / 2 - 6, p: 48, k: 1 }, { y: h / 2 + 2, hh: h / 2 - 6, p: 24, k: 2 }];
    g.fillStyle = col;
    for (const r of rows) {
      const off = ((strobePhase * r.k) % r.p + r.p) % r.p;
      for (let x = -r.p + off; x < w; x += r.p) g.fillRect(x, r.y, r.p / 2, r.hh);
    }
  }

  function draw() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastDraw) / 1000);
    lastDraw = now;
    const age = now - disp.lastT;
    const active = disp.key != null && disp.sm != null && age < 450;
    const foot = currentFoot();

    const showKey = settings.mode === 'lock' ? settings.lockKey : disp.key;
    $('keyName').textContent = showKey != null ? keyName(showKey) : '–';
    const dHz = detuneHz();
    $('footName').textContent = foot.label + (dHz > 0 ? ' Celeste' : dHz < 0 ? ' Angelica' : '');
    if (showKey != null) {
      const ft = targetFreq(showKey, foot.r), u = unisonFreq(showKey, foot.r);
      const isMut = isMutation(foot.r);
      const kind = isMut ? (settings.mutTune === 'pure' ? 'pure (beatless)' : 'tempered') : `sounds ${nearestNoteName(u)}`;
      $('targetLine').textContent = dHz
        ? `target ${ft.toFixed(2)} Hz = unison ${u.toFixed(2)} ${dHz > 0 ? '+' : '−'} ${Math.abs(dHz)} beats/s (${centsOf(ft, u) >= 0 ? '+' : '−'}${Math.abs(centsOf(ft, u)).toFixed(1)}¢)`
        : `target ${ft.toFixed(2)} Hz · ${kind}`;
    } else {
      $('targetLine').textContent = 'Play a note';
    }

    const centsEl = $('cents'), beatsEl = $('beats');
    if (active) {
      const c = disp.sm;
      if (disp.wayOff) {
        const semis = c / 100;
        centsEl.textContent = (c > 0 ? '+' : '−') + Math.abs(semis).toFixed(1) + ' st';
        beatsEl.textContent = 'way out – or a different note';
        centsEl.className = 'cents off';
      } else {
        centsEl.textContent = (c >= 0 ? '+' : '−') + Math.abs(c).toFixed(1) + '¢';
        centsEl.className = 'cents ' + cls(c);
        if (dHz) {
          // what the ear hears: beating against the unison rank
          const vsU = disp.freq - unisonFreq(disp.key, foot.r);
          beatsEl.textContent = `${Math.abs(vsU).toFixed(2)} beats/s ${vsU >= 0 ? 'sharp' : 'flat'} of unison (aim ${Math.abs(dHz)})`;
        } else {
          const beats = Math.abs(disp.freq - disp.ft);
          beatsEl.textContent = beats < 0.05 ? 'beatless' : `${beats.toFixed(beats < 10 ? 2 : 1)} beats/s ${c > 0 ? 'sharp' : 'flat'}`;
        }
      }
      $('measLine').textContent = `${disp.freq.toFixed(2)} Hz`;
    } else {
      centsEl.textContent = '–'; centsEl.className = 'cents';
      beatsEl.innerHTML = '&nbsp;';
      $('measLine').innerHTML = level > 0 && level < Math.pow(10, settings.gateDb / 20) ? 'too quiet' : '&nbsp;';
    }
    drawMeter(active);
    drawStrobe(active, dt);
    if (!$('setOverlay').classList.contains('hidden')) {
      $('levelVal').textContent = level > 0 ? (20 * Math.log10(level)).toFixed(0) + ' dB' : '–';
    }
    requestAnimationFrame(draw);
  }

  // ---------------- tuner controls ----------------
  function buildFootButtons(el, list) {
    el.innerHTML = '';
    for (const f of list) {
      const b = document.createElement('button');
      b.textContent = f.label;
      b.onclick = () => { settings.foot = f.label; autoKey = null; disp.sm = null; saveSettings(); refreshControls(); };
      el.appendChild(b);
    }
  }
  function refreshControls() {
    for (const b of document.querySelectorAll('.footages button')) b.classList.toggle('on', b.textContent === settings.foot);
    for (const b of document.querySelectorAll('#modeSeg button')) b.classList.toggle('on', b.dataset.mode === settings.mode);
    $('stepper').classList.toggle('disabled', settings.mode !== 'lock');
    $('zoomBtn').textContent = '±' + settings.zoom + '¢';
    for (const b of document.querySelectorAll('#nameSeg button')) b.classList.toggle('on', b.dataset.names === settings.names);
    for (const b of document.querySelectorAll('#mutSeg button')) b.classList.toggle('on', b.dataset.mut === settings.mutTune);
    for (const b of document.querySelectorAll('#detuneSeg button')) b.classList.toggle('on', b.dataset.detune === settings.detune);
    $('beatsVal').textContent = settings.beats.toFixed(1);
    $('beatsBox').classList.toggle('disabled', settings.detune === 'off');
    $('sens').value = settings.gateDb;
    $('sensVal').textContent = `ignore sound below ${settings.gateDb} dB`;
    const cal = model.cal, T = tuning();
    if (cal) {
      $('calName').textContent = cal.name || 'Calibration';
      $('calSub').textContent = `${keyName(69)} = ${T.A.toFixed(2)} Hz · ${T.name} · ` +
        new Date(cal.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    } else {
      $('calName').textContent = 'Not calibrated';
      $('calSub').textContent = `Using ${keyName(69)} = 440 Hz · ${T.name}`;
    }
    renderTempList();
  }

  function renderTempList() {
    const ul = $('tempList');
    ul.innerHTML = '';
    const items = [{ id: 'calibrated', name: 'Copy the 4′ Principal', note: 'Each note exactly as calibrated – keeps whatever temperament the organ is in.' }]
      .concat(Temperaments.LIST);
    for (const t of items) {
      const li = document.createElement('li');
      const isCal = t.id === 'calibrated';
      if (t.id === settings.temp || (isCal && settings.temp === 'calibrated')) li.classList.add('active');
      if (isCal && !model.cal) li.classList.add('muted');
      let fit = '';
      if (!isCal && model.cal) {
        const f = fitTemperament(model, t.off);
        if (f.rms != null) fit = ` · your 4′ is ${f.rms.toFixed(1)}¢ rms from this · ${keyName(69)} = ${(440 * Math.pow(2, f.shift / 1200)).toFixed(2)}`;
      }
      const d = document.createElement('div');
      d.innerHTML = `${t.name}<small>${t.note}${fit}</small>`;
      d.onclick = () => { settings.temp = t.id; autoKey = null; saveSettings(); refreshControls(); };
      li.appendChild(d);
      ul.appendChild(li);
    }
  }
  buildFootButtons($('footages'), FOOTAGES);
  buildFootButtons($('mutations'), MUTATIONS);
  for (const b of document.querySelectorAll('#modeSeg button')) {
    b.onclick = () => {
      if (b.dataset.mode === 'lock' && settings.mode !== 'lock' && disp.key != null) settings.lockKey = disp.key;
      settings.mode = b.dataset.mode; autoKey = null; saveSettings(); refreshControls();
    };
  }
  for (const b of document.querySelectorAll('#stepper button')) {
    b.onclick = () => {
      settings.lockKey = Math.max(KEY_LO, Math.min(KEY_HI, settings.lockKey + +b.dataset.step));
      disp.sm = null; disp.lastT = 0; saveSettings();
    };
  }
  $('zoomBtn').onclick = () => { settings.zoom = settings.zoom === 50 ? 10 : 50; saveSettings(); refreshControls(); };

  // ---------------- calibration ----------------
  const calState = { running: false, step: 0, f4: new Array(13).fill(null), skipped: new Array(13).fill(false), k0: null, hist: [], single: false, name: '' };

  function calKey(i) { return (calState.k0 != null ? calState.k0 : 60) + i; }
  function buildCalGrid() {
    const grid = $('calGrid');
    grid.innerHTML = '';
    for (let i = 0; i <= 12; i++) {
      const b = document.createElement('button');
      const f = calState.f4[i];
      b.innerHTML = `${keyName(calKey(i))}<small>${f ? f.toFixed(1) : ''}</small>`;
      if (f) b.classList.add('done');
      if (calState.skipped[i]) b.classList.add('skip');
      if (calState.running && i === calState.step) b.classList.add('cur');
      b.onclick = () => { // re-record a single note
        calState.step = i; calState.single = true; calState.hist = []; calState.running = true;
        showCalPhase('run'); buildCalGrid(); updateCalPrompt();
      };
      grid.appendChild(b);
    }
  }
  function updateCalPrompt() {
    $('calPrompt').textContent = 'Play ' + (calState.k0 == null && calState.step === 0 ? 'C' : keyName(calKey(calState.step)));
    $('calProg').style.width = '0%';
  }
  function showCalPhase(p) {
    $('calIntro').classList.toggle('hidden', p !== 'intro');
    $('calRun').classList.toggle('hidden', p !== 'run');
    $('calDone').classList.toggle('hidden', p !== 'done');
    $('calGrid').classList.toggle('hidden', p === 'intro');
  }
  function openCalibration() {
    Object.assign(calState, { running: false, step: 0, f4: new Array(13).fill(null), skipped: new Array(13).fill(false), k0: null, hist: [], single: false });
    $('calNameInput').value = '';
    showCalPhase('intro');
    $('calOverlay').classList.remove('hidden');
  }
  function closeCalibration() { calState.running = false; $('calOverlay').classList.add('hidden'); }

  function expectedFor(i) {
    let best = null;
    for (let j = 0; j <= 12; j++) {
      if (!calState.f4[j] || j === i) continue;
      if (best == null || Math.abs(j - i) < Math.abs(best - i)) best = j;
    }
    if (best != null) return { f: calState.f4[best] * Math.pow(2, (i - best) / 12), win: 60 };
    if (calState.k0 != null) return { f: 2 * 440 * Math.pow(2, (calState.k0 + i - 69) / 12), win: 150 };
    return null;
  }

  function nextStep() {
    if (calState.single) return finishCalibration();
    for (let i = calState.step + 1; i <= 12; i++) if (!calState.f4[i] && !calState.skipped[i]) { calState.step = i; return startStep(); }
    finishCalibration();
  }
  function startStep() { calState.hist = []; buildCalGrid(); updateCalPrompt(); }

  function calibrationFrame(rough, now) {
    let fT = null, k0 = null;
    if (rough.valid) {
      const ex = expectedFor(calState.step);
      if (ex) {
        if (Math.abs(centsOf(rough.freq, ex.f)) < ex.win) fT = ex.f;
      } else {
        // first note: work out whether the player chose c′–c″ or tenor c–c′ (4′ sounds an octave up)
        for (const [kk, fc] of [[60, 523.25], [48, 261.63]]) {
          if (Math.abs(centsOf(rough.freq, fc)) < 150) { fT = rough.freq; k0 = kk; }
        }
      }
    }
    const live = $('calLive');
    if (!fT) {
      calState.hist = [];
      $('calProg').style.width = '0%';
      live.textContent = rough.valid ? `hearing ${rough.freq.toFixed(1)} Hz (${nearestNoteName(rough.freq)}) – not the expected note` : 'listening…';
      return;
    }
    const m = measureAt(fT);
    if (!m) return;
    live.textContent = `${m.freq.toFixed(2)} Hz`;
    const H = calState.hist;
    H.push({ t: now, f: m.freq });
    while (H.length && now - H[0].t > 1300) H.shift();
    const span = H.length ? now - H[0].t : 0;
    const cs = H.map((p) => centsOf(p.f, H[0].f));
    const range = Math.max(...cs) - Math.min(...cs);
    $('calProg').style.width = Math.min(100, (span / 1200) * 100 * (range < 4 ? 1 : 0.5)) + '%';
    if (span >= 1200 && H.length >= 12 && range < 4) {
      const fs = H.map((p) => p.f).sort((a, b) => a - b);
      const med = fs[fs.length >> 1];
      if (calState.k0 == null) calState.k0 = k0 != null ? k0 : 60;
      calState.f4[calState.step] = med;
      calState.skipped[calState.step] = false;
      if (navigator.vibrate) navigator.vibrate(60);
      nextStep();
    }
  }

  function finishCalibration() {
    calState.running = false;
    calState.single = false;
    const tmp = { k0: calState.k0 != null ? calState.k0 : 60, f4: calState.f4 };
    const M = deriveModel(tmp);
    buildCalGrid();
    showCalPhase('done');
    const count = calState.f4.filter(Boolean).length;
    if (!count) {
      $('calSummary').innerHTML = '<p>No notes captured.</p>';
      $('calSave').disabled = true;
      return;
    }
    $('calSave').disabled = false;
    const aKey = keyName(69);
    const temperament = M.maxDev < 2.5 ? `close to equal temperament (largest deviation ${M.maxDev.toFixed(1)}¢)`
      : `unequal – notes deviate up to ${M.maxDev.toFixed(1)}¢ from equal`;
    $('calSummary').innerHTML =
      `<div class="big-a">${aKey} = ${M.A.toFixed(2)} Hz</div>` +
      `<div class="sub" style="text-align:left">key ${aKey} on the 4′ sounds ${(2 * M.A).toFixed(2)} Hz · ` +
      `${count} of 13 notes captured<br>Temperament: ${temperament}` +
      (() => { const c = closestTemperament(M); return c && count >= 8 ? `<br>Closest named temperament: <b>${c.t.name}</b> (${c.rms.toFixed(1)}¢ rms)` : ''; })() +
      `</div>`;
    drawTempChart(M);
  }

  function drawTempChart(M) {
    const cv = $('tempChart');
    const { g, w, h } = fitCanvas(cv);
    g.clearRect(0, 0, w, h);
    const vals = M.off; // relative to equal temperament at the measured a′
    const lim = Math.max(5, Math.ceil(Math.max(...vals.map(Math.abs)) / 5) * 5);
    const cy = h / 2 - 8, bw = (w - 20) / 12;
    g.strokeStyle = '#45433f'; g.beginPath(); g.moveTo(10, cy); g.lineTo(w - 10, cy); g.stroke();
    g.font = '11px system-ui'; g.textAlign = 'center';
    vals.forEach((v, i) => {
      const x = 10 + i * bw, bh = (v / lim) * (h / 2 - 28);
      g.fillStyle = Math.abs(v) < 1 ? COL.good : COL.gold;
      g.fillRect(x + 4, v >= 0 ? cy - bh : cy, bw - 8, Math.abs(bh) || 1);
      g.fillStyle = COL.dim;
      g.fillText(PCN[i], x + bw / 2, h - 6);
      g.fillText((v >= 0 ? '+' : '') + v.toFixed(1), x + bw / 2, v >= 0 ? cy - bh - 4 : cy - bh + 12);
    });
    g.textAlign = 'left'; g.fillText(`±${lim}¢`, 10, 12);
  }

  $('btnCal').onclick = openCalibration;
  $('calInfo').onclick = () => openSettings();
  $('calClose').onclick = closeCalibration;
  $('calBegin').onclick = () => {
    calState.name = $('calNameInput').value.trim();
    calState.running = true; calState.step = 0;
    showCalPhase('run'); startStep();
  };
  $('calSkip').onclick = () => { calState.skipped[calState.step] = true; nextStep(); };
  $('calBack').onclick = () => {
    if (calState.step > 0) calState.step--;
    calState.f4[calState.step] = null; calState.skipped[calState.step] = false;
    if (calState.step === 0 && !calState.f4.some(Boolean)) calState.k0 = null;
    startStep();
  };
  $('calRedo').onclick = () => {
    Object.assign(calState, { running: true, step: 0, f4: new Array(13).fill(null), skipped: new Array(13).fill(false), k0: null, single: false });
    showCalPhase('run'); startStep();
  };
  $('calSave').onclick = () => {
    const cal = {
      id: Date.now().toString(36), name: calState.name || 'Calibration',
      date: new Date().toISOString(), k0: calState.k0 != null ? calState.k0 : 60, f4: calState.f4.slice(),
    };
    cals.unshift(cal);
    store.save('cals', cals);
    activeId = cal.id; store.save('active', activeId);
    model = deriveModel(cal);
    autoKey = null;
    closeCalibration();
    refreshControls();
  };

  // ---------------- settings ----------------
  function renderCalList() {
    const ul = $('calList');
    ul.innerHTML = '';
    const add = (cal) => {
      const li = document.createElement('li');
      const M = deriveModel(cal);
      if ((cal ? cal.id : null) === (model.cal ? model.cal.id : null)) li.classList.add('active');
      const d = document.createElement('div');
      d.innerHTML = cal
        ? `${escapeHtml(cal.name)}<small>${new Date(cal.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · ${keyName(69)} = ${M.A.toFixed(2)} Hz</small>`
        : `Uncalibrated<small>${keyName(69)} = 440 Hz, equal temperament</small>`;
      d.onclick = () => {
        activeId = cal ? cal.id : null; store.save('active', activeId);
        model = deriveModel(cal); autoKey = null; renderCalList(); refreshControls();
      };
      li.appendChild(d);
      if (cal) {
        const del = document.createElement('button');
        del.textContent = 'Delete';
        del.onclick = () => {
          if (!confirm(`Delete calibration “${cal.name}”?`)) return;
          cals = cals.filter((c) => c.id !== cal.id); store.save('cals', cals);
          if (activeId === cal.id) { activeId = null; store.save('active', null); model = deriveModel(null); }
          renderCalList(); refreshControls();
        };
        li.appendChild(del);
      }
      ul.appendChild(li);
    };
    cals.forEach(add);
    add(null);
  }
  function escapeHtml(s) { return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function openSettings() { renderCalList(); refreshControls(); $('setOverlay').classList.remove('hidden'); }
  $('btnSettings').onclick = openSettings;
  $('setClose').onclick = () => $('setOverlay').classList.add('hidden');
  for (const b of document.querySelectorAll('#nameSeg button')) b.onclick = () => { settings.names = b.dataset.names; saveSettings(); refreshControls(); renderCalList(); };
  for (const b of document.querySelectorAll('#mutSeg button')) b.onclick = () => { settings.mutTune = b.dataset.mut; autoKey = null; saveSettings(); refreshControls(); };
  for (const b of document.querySelectorAll('#detuneSeg button')) {
    b.onclick = () => { settings.detune = b.dataset.detune; autoKey = null; disp.sm = null; saveSettings(); refreshControls(); };
  }
  for (const b of document.querySelectorAll('#beatsBox button')) {
    b.onclick = () => {
      settings.beats = Math.max(0.5, Math.min(15, Math.round((settings.beats + +b.dataset.db) * 10) / 10));
      autoKey = null; saveSettings(); refreshControls();
    };
  }
  $('sens').oninput = (e) => { settings.gateDb = +e.target.value; saveSettings(); refreshControls(); };

  // ---------------- start ----------------
  $('btnStart').onclick = async () => {
    $('startErr').textContent = '';
    try {
      await startAudio();
      $('startOverlay').classList.add('hidden');
      if (!model.cal && !cals.length) openCalibration();
    } catch (e) {
      $('startErr').textContent = 'Could not open the microphone: ' + (e.message || e.name) +
        (location.protocol !== 'https:' && location.hostname !== 'localhost' ? ' (the page must be served over https)' : '');
    }
  };

  COL.good = css('--good'); COL.warn = css('--warn'); COL.bad = css('--bad'); COL.gold = css('--gold'); COL.dim = css('--dim');
  refreshControls();
  requestAnimationFrame(draw);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
