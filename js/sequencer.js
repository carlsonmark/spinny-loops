// Drum step sequencer: tracks, patterns A-D, scheduler, and the grid UI.

const STEPS = 16;
const PATTERN_COUNT = 4;
const PATTERN_NAMES = ['A', 'B', 'C', 'D'];
const VELOCITY = [0, 0.4, 0.7, 1];          // off, soft, normal, accent
const VELOCITY_NEXT = [2, 0, 3, 1];          // click cycle: off -> normal -> accent -> soft -> off
const VELOCITY_CHARS = { '-': 0, 's': 1, 'x': 2, 'X': 3 };

// Slider definitions for the per-track editor. `rerender` params need a new buffer;
// the others are applied to live audio nodes.
const PARAM_DEFS = [
  { key: 'start',      label: 'Start',        min: 0,   max: 0.99,  step: 0.01, fmt: (v) => Math.round(v * 100) + '%', rerender: true },
  { key: 'tune',       label: 'Tune',         min: 20,  max: 12000, log: true,  fmt: (v) => Math.round(v) + ' Hz', rerender: true },
  { key: 'focus',      label: 'Focus',        min: 0,   max: 500,   step: 1,    fmt: (v) => (v ? '±' + v + ' Hz' : 'off'), rerender: true },
  { key: 'sweep',      label: 'Pitch sweep',  min: 0,   max: 1000,  step: 1,    fmt: (v) => Math.round(v) + ' Hz', rerender: true },
  { key: 'sweepMs',    label: 'Sweep time',   min: 1,   max: 300,   log: true,  fmt: (v) => Math.round(v) + ' ms', rerender: true },
  { key: 'lb',         label: 'Decay (LB)',   min: 0.5, max: 200,   log: true,  fmt: (v) => v.toFixed(1) + ' Hz', rerender: true },
  { key: 'lengthMs',   label: 'Length',       min: 20,  max: 3000,  log: true,  fmt: (v) => Math.round(v) + ' ms', rerender: true },
  { key: 'attackMs',   label: 'Attack',       min: 0,   max: 50,    step: 0.5,  fmt: (v) => v + ' ms', rerender: true },
  { key: 'flams',      label: 'Flams',        min: 1,   max: 5,     step: 1,    fmt: (v) => String(v), rerender: true },
  { key: 'flamMs',     label: 'Flam gap',     min: 2,   max: 40,    step: 1,    fmt: (v) => v + ' ms', rerender: true },
  { key: 'filterFreq', label: 'Filter freq',  min: 20,  max: 18000, log: true,  fmt: (v) => Math.round(v) + ' Hz' },
  { key: 'filterQ',    label: 'Filter Q',     min: 0.1, max: 20,    log: true,  fmt: (v) => v.toFixed(2) },
  { key: 'vol',        label: 'Volume',       min: 0,   max: 1.5,   step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'pan',        label: 'Pan',          min: -1,  max: 1,     step: 0.01, fmt: (v) => (v === 0 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100)) },
];

const seq = {
  bpm: 120,
  swing: 50,                 // percent; 50 = straight
  chain: false,
  current: 0,                // pattern being edited / played
  queued: null,              // pattern to switch to at the end of the bar
  tracks: [],                // drum tracks
  synths: [],                // synth rows (see synth.js)
  // Per pattern: drum trackId -> velocity array, 's' + synthId -> [{ step, note, len }]
  patterns: Array.from({ length: PATTERN_COUNT }, () => ({})),
  playing: false,
  step: 0,
  nextTime: 0,
  timer: null,
  visualQueue: [],
  nextId: 1,
};

// ---------- tracks ----------

function addTrack(type, sampleName) {
  const ctx = getAudioContext();
  const t = {
    id: seq.nextId++,
    type,
    sampleName: sampleName !== undefined ? sampleName : (samples[0] ? samples[0].name : null),
    params: instrumentParams(type),
    muted: false,
    open: false,
    buffer: null,
  };
  t.filter = ctx.createBiquadFilter();
  t.gain = ctx.createGain();
  t.panner = ctx.createStereoPanner();
  t.filter.connect(t.gain).connect(t.panner).connect(getMaster());
  applyLiveParams(t);
  renderTrack(t);
  seq.tracks.push(t);
  return t;
}

function removeTrack(t) {
  t.panner.disconnect();
  seq.tracks = seq.tracks.filter((x) => x !== t);
  for (const p of seq.patterns) delete p[t.id];
}

function trackSample(t) {
  return samples.find((s) => s.name === t.sampleName) || null;
}

function renderTrack(t) {
  const fid = trackSample(t);
  if (!fid) { t.buffer = null; return; }
  const ctx = getAudioContext();
  const data = renderDrum(fid, t.params, ctx.sampleRate);
  t.buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
  t.buffer.getChannelData(0).set(data);
}

// Applies filter/volume/pan to a track's node chain (its live one by default,
// or a copy built for WAV export).
function applyLiveParams(t, nodes) {
  const n = nodes || t;
  const p = t.params;
  const bypass = p.filterType === 'none';
  n.filter.type = bypass ? 'allpass' : p.filterType;
  n.filter.frequency.value = p.filterFreq;
  n.filter.Q.value = bypass ? 0.0001 : p.filterQ;
  n.gain.gain.value = t.muted ? 0 : p.vol;
  n.panner.pan.value = p.pan;
}

// `out` (optional) redirects playback to another context: { ctx, inputs: Map(track -> filter node) }.
function outputFor(t, out) {
  return out ? { ctx: out.ctx, dest: out.inputs.get(t) } : { ctx: getAudioContext(), dest: t.filter };
}

function setTrackType(t, type) {
  t.type = type;
  t.params = instrumentParams(type);
  applyLiveParams(t);
  renderTrack(t);
}

function triggerTrack(t, when, velocity, out) {
  if (!t.buffer || t.muted) return;
  const { ctx, dest } = outputFor(t, out);
  const src = ctx.createBufferSource();
  src.buffer = t.buffer;
  const g = ctx.createGain();
  g.gain.value = velocity;
  src.connect(g).connect(dest);
  src.start(when);
}

// Schedules everything (drums and synth notes) on one step of a pattern.
function scheduleStep(patternIndex, step, when, stepDur, out) {
  for (const t of seq.tracks) {
    const v = stepsFor(patternIndex, t)[step];
    if (v) triggerTrack(t, when, VELOCITY[v], out);
  }
  scheduleSynthStep(patternIndex, step, when, stepDur, out);
}

function swingDelay(step, stepDur) {
  return step % 2 === 1 ? ((seq.swing - 50) / 50) * stepDur : 0;
}

function stepsFor(patternIndex, t) {
  const p = seq.patterns[patternIndex];
  if (!p[t.id]) p[t.id] = new Array(STEPS).fill(0);
  return p[t.id];
}

function patternIsEmpty(i) {
  return seq.tracks.every((t) => !(seq.patterns[i][t.id] || []).some((v) => v)) && synthPatternEmpty(i);
}

// ---------- transport / scheduler ----------

const LOOKAHEAD = 0.12;      // seconds scheduled ahead
const TICK_MS = 25;

function start() {
  const ctx = getAudioContext();
  ctx.resume();
  seq.playing = true;
  seq.step = 0;
  seq.nextTime = ctx.currentTime + 0.05;
  playedPattern = seq.current;
  seq.timer = setInterval(tick, TICK_MS);
  tick();
  requestAnimationFrame(drawPlayhead);
}

function stop() {
  seq.playing = false;
  clearInterval(seq.timer);
  seq.visualQueue = [];
  if (seq.queued !== null) { seq.current = seq.queued; seq.queued = null; }
  document.querySelectorAll('.playhead').forEach((e) => e.classList.remove('playhead'));
  renderDrums(seq.current);
}

function tick() {
  const ctx = getAudioContext();
  const stepDur = 60 / seq.bpm / 4;
  while (seq.nextTime < ctx.currentTime + LOOKAHEAD) {
    const when = seq.nextTime + swingDelay(seq.step, stepDur);
    scheduleStep(seq.current, seq.step, when, stepDur);
    seq.visualQueue.push({ step: seq.step, pattern: seq.current, time: when });
    seq.nextTime += stepDur;
    seq.step++;
    if (seq.step >= STEPS) {
      seq.step = 0;
      advancePattern();
    }
  }
}

function advancePattern() {
  if (seq.queued !== null) {
    seq.current = seq.queued;
    seq.queued = null;
  } else if (seq.chain) {
    for (let k = 1; k <= PATTERN_COUNT; k++) {
      const i = (seq.current + k) % PATTERN_COUNT;
      if (!patternIsEmpty(i)) { seq.current = i; break; }
    }
  }
}

let shownPattern = -1;      // pattern currently displayed in the grid
let playedPattern = -1;     // pattern the playhead is in
function drawPlayhead() {
  if (!seq.playing) return;
  const now = getAudioContext().currentTime;
  let latest = null;
  while (seq.visualQueue.length && seq.visualQueue[0].time <= now) latest = seq.visualQueue.shift();
  if (latest) {
    if (latest.pattern !== playedPattern) {
      playedPattern = latest.pattern;
      if (shownPattern !== playedPattern) renderDrums(playedPattern);
    }
    document.querySelectorAll('.playhead').forEach((e) => e.classList.remove('playhead'));
    document.querySelectorAll(`.step[data-step="${latest.step}"], .cell[data-step="${latest.step}"]`).forEach((e) => e.classList.add('playhead'));
  }
  requestAnimationFrame(drawPlayhead);
}

function selectPattern(i) {
  if (seq.playing && i !== seq.current) seq.queued = i;
  else { seq.current = i; seq.queued = null; }
  renderDrums(i);
}

// ---------- presets, save/load ----------

function applyPatternPreset(name) {
  const preset = PATTERN_PRESETS[name];
  seq.bpm = preset.bpm;
  seq.swing = preset.swing;
  const target = shownPattern >= 0 ? shownPattern : seq.current;
  seq.patterns[target] = {};
  for (const [type, str] of Object.entries(preset.tracks)) {
    const t = seq.tracks.find((x) => x.type === type) || addTrack(type);
    seq.patterns[target][t.id] = [...str].map((c) => VELOCITY_CHARS[c] || 0);
  }
  renderTransport();
  renderDrums(target);
}

function clearPattern() {
  const target = shownPattern >= 0 ? shownPattern : seq.current;
  seq.patterns[target] = {};
  renderDrums(target);
}

function serialize() {
  return {
    app: 'spinny-loops', version: 2,
    bpm: seq.bpm, swing: seq.swing, chain: seq.chain,
    root: keys.root, scale: keys.scale,
    tracks: seq.tracks.map((t) => ({ type: t.type, sampleName: t.sampleName, params: t.params, muted: t.muted })),
    synths: seq.synths.map((t) => ({ type: t.type, sampleName: t.sampleName, params: t.params, muted: t.muted })),
    patterns: seq.patterns.map((p) => seq.tracks.map((t) => (p[t.id] || new Array(STEPS).fill(0)).slice())),
    synthPatterns: seq.patterns.map((p) => seq.synths.map((t) => (p['s' + t.id] || []).map((n) => ({ step: n.step, note: n.note, len: n.len })))),
  };
}

function deserialize(data, quiet) {
  if (data.app !== 'spinny-loops') throw new Error('Not a Spinny Loops pattern file');
  if (seq.playing) stop();
  for (const t of [...seq.tracks]) removeTrack(t);
  for (const t of [...seq.synths]) removeSynth(t);
  seq.bpm = data.bpm; seq.swing = data.swing; seq.chain = !!data.chain;
  if (data.root !== undefined) keys.root = data.root;
  if (data.scale && SCALES[data.scale]) keys.scale = data.scale;
  document.getElementById('key-root').value = keys.root;
  document.getElementById('key-scale').value = keys.scale;
  seq.current = 0; seq.queued = null;
  seq.patterns = Array.from({ length: PATTERN_COUNT }, () => ({}));
  data.tracks.forEach((d, idx) => {
    const t = addTrack(d.type, d.sampleName);
    t.params = Object.assign(instrumentParams(d.type), d.params);
    t.muted = !!d.muted;
    applyLiveParams(t);
    renderTrack(t);
    data.patterns.forEach((p, pi) => { if (p[idx]) seq.patterns[pi][t.id] = p[idx].slice(0, STEPS); });
  });
  keys.armed = null;
  (data.synths || []).forEach((d, idx) => {
    const t = addSynth(d.type);
    if (!t) return;
    t.sampleName = d.sampleName;
    t.params = Object.assign(synthParams(d.type), d.params);
    t.muted = !!d.muted;
    applyLiveParams(t);
    renderSynth(t);
    (data.synthPatterns || []).forEach((p, pi) => { if (p[idx]) seq.patterns[pi]['s' + t.id] = p[idx].map((n) => Object.assign({}, n)); });
  });
  const missing = [...new Set([...seq.tracks, ...seq.synths].filter((t) => t.sampleName && !trackSample(t)).map((t) => t.sampleName))];
  renderTransport();
  renderDrums(0);
  if (missing.length && !quiet) alert('Load these FID files to hear all tracks:\n' + missing.join('\n'));
}

// Called by app.js when the list of loaded samples changes.
function onSamplesChanged() {
  for (const t of seq.tracks) {
    if (!t.sampleName && samples[0]) t.sampleName = samples[0].name;
    if (!t.buffer) renderTrack(t);
  }
  for (const t of seq.synths) {
    if (!t.sampleName && samples[0]) t.sampleName = samples[0].name;
    if (!t.voice) renderSynth(t);
  }
  renderDrums();
}

// ---------- UI ----------

function el(tag, attrs, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
}

function renderTransport() {
  document.getElementById('bpm').value = seq.bpm;
  document.getElementById('swing').value = seq.swing;
  document.getElementById('swing-val').textContent = seq.swing + '%';
  document.getElementById('chain').checked = seq.chain;
  document.getElementById('play').textContent = seq.playing ? 'Stop' : 'Play';
}

function updatePatternButtons(shown) {
  if (shown === undefined) shown = shownPattern >= 0 ? shownPattern : seq.current;
  const bar = document.getElementById('pattern-buttons');
  bar.innerHTML = '';
  PATTERN_NAMES.forEach((name, i) => {
    const cls = ['pattern-btn'];
    if (i === shown) cls.push('active');
    if (i === seq.queued) cls.push('queued');
    if (patternIsEmpty(i)) cls.push('empty');
    bar.append(el('button', { class: cls.join(' '), onclick: () => selectPattern(i) }, name));
  });
}

// Redraws the pattern buttons, drum grid and synth rows for one pattern.
function renderDrums(patternIndex) {
  const shown = patternIndex !== undefined ? patternIndex : (shownPattern >= 0 ? shownPattern : seq.current);
  shownPattern = shown;
  updatePatternButtons(shown);

  const grid = document.getElementById('drum-grid');
  grid.innerHTML = '';
  if (!seq.tracks.length) {
    grid.append(el('p', { class: 'hint' }, 'No tracks yet. Add one below, or pick a preset pattern.'));
  }
  for (const t of seq.tracks) grid.append(renderTrackRow(t, shown));
  renderKeys(shown);
}

function sampleSelect(t, onChange) {
  const sel = el('select', { class: 'sample-select', title: 'FID used by this track',
    onchange: (e) => { t.sampleName = e.target.value || null; onChange(); } });
  if (!samples.length) sel.append(el('option', { value: '' }, 'load an FID…'));
  for (const s of samples) {
    const o = el('option', { value: s.name }, s.name);
    if (s.name === t.sampleName) o.selected = true;
    sel.append(o);
  }
  if (t.sampleName && !trackSample(t)) {
    sel.prepend(el('option', { value: t.sampleName, selected: '' }, '⚠ ' + t.sampleName));
  }
  return sel;
}

function renderTrackRow(t, patternIndex) {
  const inst = INSTRUMENTS[t.type];
  const row = el('div', { class: 'track' });
  const rerender = () => renderDrums(patternIndex);

  const head = el('div', { class: 'track-head' },
    el('span', { class: 'track-label', style: `border-color:${inst.color}`, title: 'Click to audition',
      onclick: () => { getAudioContext().resume(); triggerTrack(t, 0, VELOCITY[3]); } }, inst.label),
    sampleSelect(t, () => renderTrack(t)),
    el('button', { class: 'small' + (t.muted ? ' on' : ''), title: 'Mute',
      onclick: () => { t.muted = !t.muted; applyLiveParams(t); rerender(); } }, 'M'),
    el('button', { class: 'small' + (t.open ? ' on' : ''), title: 'Edit sound',
      onclick: () => { t.open = !t.open; rerender(); } }, '⚙'),
    el('button', { class: 'small', title: 'Remove track',
      onclick: () => { removeTrack(t); rerender(); } }, '×'));

  const steps = stepsFor(patternIndex, t);
  const stepBox = el('div', { class: 'steps' });
  steps.forEach((v, i) => {
    const b = el('button', { class: `step v${v}` + (i % 4 === 0 ? ' beat' : ''), 'data-step': i,
      style: `--c:${inst.color}`, title: 'Click: off → normal → accent → soft',
      onclick: () => { steps[i] = VELOCITY_NEXT[steps[i]]; b.className = `step v${steps[i]}` + (i % 4 === 0 ? ' beat' : '');
        updatePatternButtons(patternIndex); } });
    stepBox.append(b);
  });

  row.append(head, stepBox);
  if (t.open) {
    row.append(renderParamEditor(t, PARAM_DEFS, INSTRUMENTS,
      (type) => { setTrackType(t, type); rerender(); }, () => renderTrack(t)));
  }
  return row;
}

function audition(t) {
  getAudioContext().resume();
  if (t.kind === 'synth') {
    const h = noteOn(t, rollNotes(t)[0] + 12, 0);
    if (h) h.release(getAudioContext().currentTime + 0.6);
  } else {
    triggerTrack(t, 0, VELOCITY[3]);
  }
}

// Sound editor shared by drum tracks and synth rows. `onType` applies a new preset,
// `rerenderSound` rebuilds the track's buffer after a `rerender` param changes.
function renderParamEditor(t, defs, presets, onType, rerenderSound) {
  const box = el('div', { class: 'editor' });

  const typeSel = el('select', { onchange: (e) => onType(e.target.value) });
  for (const [key, inst] of Object.entries(presets)) {
    const o = el('option', { value: key }, inst.label);
    if (key === t.type) o.selected = true;
    typeSel.append(o);
  }
  box.append(el('label', {}, el('span', {}, 'Preset'), typeSel));

  const filterSel = el('select', { onchange: (e) => { t.params.filterType = e.target.value; applyLiveParams(t); } });
  for (const f of ['none', 'lowpass', 'highpass', 'bandpass']) {
    const o = el('option', { value: f }, f);
    if (f === t.params.filterType) o.selected = true;
    filterSel.append(o);
  }
  box.append(el('label', {}, el('span', {}, 'Filter'), filterSel));

  let pending = false;
  const scheduleRender = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; rerenderSound(); });
  };

  for (const d of defs) {
    const toSlider = (v) => (d.log ? Math.log(v) : v);
    const fromSlider = (s) => (d.log ? Math.exp(s) : s);
    const val = el('span', { class: 'val' }, d.fmt(t.params[d.key]));
    const input = el('input', {
      type: 'range', min: toSlider(d.min), max: toSlider(d.max),
      step: d.log ? 'any' : d.step, value: toSlider(t.params[d.key]),
      oninput: (e) => {
        let v = fromSlider(+e.target.value);
        if (!d.log && d.step >= 1) v = Math.round(v);
        t.params[d.key] = v;
        val.textContent = d.fmt(v);
        if (d.rerender) scheduleRender(); else applyLiveParams(t);
      },
      onchange: () => audition(t),
    });
    box.append(el('label', {}, el('span', {}, d.label), input, val));
  }
  return box;
}

function initSequencer() {
  const typeSel = document.getElementById('add-track-type');
  for (const [key, inst] of Object.entries(INSTRUMENTS)) typeSel.append(el('option', { value: key }, inst.label));
  document.getElementById('add-track').addEventListener('click', () => { addTrack(typeSel.value); renderDrums(); });

  const presetSel = document.getElementById('preset-pattern');
  for (const name of Object.keys(PATTERN_PRESETS)) presetSel.append(el('option', { value: name }, name));
  presetSel.addEventListener('change', () => {
    if (presetSel.value) applyPatternPreset(presetSel.value);
    presetSel.value = '';
  });

  document.getElementById('play').addEventListener('click', () => {
    if (seq.playing) stop(); else start();
    renderTransport();
  });
  document.getElementById('bpm').addEventListener('change', (e) => {
    seq.bpm = Math.min(300, Math.max(30, +e.target.value || 120));
    renderTransport();
  });
  document.getElementById('swing').addEventListener('input', (e) => {
    seq.swing = +e.target.value;
    document.getElementById('swing-val').textContent = seq.swing + '%';
  });
  document.getElementById('chain').addEventListener('change', (e) => { seq.chain = e.target.checked; });
  document.getElementById('clear').addEventListener('click', clearPattern);

  document.getElementById('save').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'spinny-loops-pattern.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  });
  const loadInput = document.getElementById('load-input');
  document.getElementById('load').addEventListener('click', () => loadInput.click());
  loadInput.addEventListener('change', async () => {
    const file = loadInput.files[0];
    loadInput.value = '';
    if (!file) return;
    try { deserialize(JSON.parse(await file.text())); }
    catch (err) { alert('Could not load pattern: ' + err.message); }
  });

  // Space toggles play/stop (except while typing). keyup is also cancelled so a
  // focused button doesn't get "clicked" by the same key press.
  const spaceIsOurs = (e) => e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName);
  document.addEventListener('keydown', (e) => {
    if (!spaceIsOurs(e)) return;
    e.preventDefault();
    if (!e.repeat) document.getElementById('play').click();
  });
  document.addEventListener('keyup', (e) => { if (spaceIsOurs(e)) e.preventDefault(); });

  renderTransport();
}

