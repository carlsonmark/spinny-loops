// Synth ("keys") rows: up to 3 pitched tracks with a piano roll each, scale lock,
// and live play from the computer keyboard.

const MAX_SYNTHS = 3;
const ROLL_OCTAVES = 2;

const keys = {
  root: 0,              // index into NOTE_NAMES
  scale: 'Minor',
  armed: null,          // synth track id that receives live keyboard input
  record: false,
  liveOctave: 0,        // live keyboard octave shift relative to the track's octave
};

const SYNTH_PARAM_DEFS = [
  { key: 'tune',      label: 'Voice pitch', min: 40,  max: 2000,  log: true,  fmt: (v) => Math.round(v) + ' Hz', rerender: true },
  { key: 'focus',     label: 'Focus',       min: 0,   max: 500,   step: 1,    fmt: (v) => (v ? '±' + v + ' Hz' : 'whole spectrum'), rerender: true },
  { key: 'attackMs',  label: 'Attack',      min: 1,   max: 2000,  log: true,  fmt: (v) => Math.round(v) + ' ms' },
  { key: 'lb',        label: 'Decay (LB)',  min: 0.1, max: 50,    log: true,  fmt: (v) => v.toFixed(1) + ' Hz' },
  { key: 'sustain',   label: 'Sustain',     min: 0,   max: 1,     step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'releaseMs', label: 'Release',     min: 5,   max: 3000,  log: true,  fmt: (v) => Math.round(v) + ' ms' },
  { key: 'detune',    label: 'Detune',      min: 0,   max: 50,    step: 1,    fmt: (v) => (v ? '±' + v + ' ct' : 'off') },
  { key: 'filterFreq',label: 'Filter freq', min: 20,  max: 18000, log: true,  fmt: (v) => Math.round(v) + ' Hz' },
  { key: 'filterQ',   label: 'Filter Q',    min: 0.1, max: 20,    log: true,  fmt: (v) => v.toFixed(2) },
  { key: 'vol',       label: 'Volume',      min: 0,   max: 1.5,   step: 0.01, fmt: (v) => Math.round(v * 100) + '%' },
  { key: 'pan',       label: 'Pan',         min: -1,  max: 1,     step: 0.01, fmt: (v) => (v === 0 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100)) },
];

// ---------- notes & scales ----------

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const noteName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);

function inScale(m) {
  return SCALES[keys.scale].includes((m - keys.root + 120) % 12);
}

// Scale notes shown in a track's piano roll, low to high.
function rollNotes(t) {
  const lo = (t.params.octave + 1) * 12 + keys.root;
  const out = [];
  for (let m = lo; m <= lo + 12 * ROLL_OCTAVES; m++) if (inScale(m)) out.push(m);
  return out;
}

function snapToScale(m) {
  for (let d = 0; d < 12; d++) {
    if (inScale(m - d)) return m - d;
    if (inScale(m + d)) return m + d;
  }
  return m;
}

// Live keyboard: home row = scale degrees, top row = an octave higher.
const LIVE_ROWS = [
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'],
];

function liveKeyToMidi(code, t) {
  const scale = SCALES[keys.scale];
  for (let r = 0; r < LIVE_ROWS.length; r++) {
    const i = LIVE_ROWS[r].indexOf(code);
    if (i < 0) continue;
    const degree = i + r * scale.length;
    const oct = Math.floor(degree / scale.length);
    return (t.params.octave + keys.liveOctave + 1 + oct) * 12 + keys.root + scale[degree % scale.length];
  }
  return null;
}

// ---------- tracks ----------

function addSynth(type) {
  if (seq.synths.length >= MAX_SYNTHS) return null;
  const ctx = getAudioContext();
  const t = {
    id: seq.nextId++, kind: 'synth', type,
    sampleName: samples[0] ? samples[0].name : null,
    params: synthParams(type), muted: false, open: false, voice: null,
  };
  t.filter = ctx.createBiquadFilter();
  t.gain = ctx.createGain();
  t.panner = ctx.createStereoPanner();
  t.filter.connect(t.gain).connect(t.panner).connect(getMaster());
  applyLiveParams(t);
  renderSynth(t);
  seq.synths.push(t);
  if (keys.armed === null) keys.armed = t.id;
  return t;
}

function removeSynth(t) {
  t.panner.disconnect();
  seq.synths = seq.synths.filter((x) => x !== t);
  for (const p of seq.patterns) delete p['s' + t.id];
  if (keys.armed === t.id) keys.armed = seq.synths[0] ? seq.synths[0].id : null;
}

function renderSynth(t) {
  const fid = trackSample(t);
  if (!fid) { t.voice = null; return; }
  const ctx = getAudioContext();
  const v = renderSynthVoice(fid, t.params, ctx.sampleRate);
  const buffer = ctx.createBuffer(1, v.data.length, ctx.sampleRate);
  buffer.getChannelData(0).set(v.data);
  t.voice = { buffer, loopStart: v.loopStart, loopEnd: v.loopEnd };
}

function setSynthType(t, type) {
  t.type = type;
  t.params = synthParams(type);
  applyLiveParams(t);
  renderSynth(t);
}

function synthNotes(patternIndex, t) {
  const p = seq.patterns[patternIndex];
  if (!p['s' + t.id]) p['s' + t.id] = [];
  return p['s' + t.id];
}

// Start a note; returns a handle whose release(time) ends it.
function noteOn(t, midi, when, velocity, out) {
  if (!t.voice || t.muted) return null;
  const { ctx, dest } = outputFor(t, out);
  const p = t.params;
  const start = Math.max(when, ctx.currentTime);
  const g = ctx.createGain();
  const detunes = p.detune ? [-p.detune, p.detune] : [0];
  const peak = (velocity === undefined ? 0.8 : velocity) / Math.sqrt(detunes.length);
  const attack = p.attackMs / 1000;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(peak, start + attack);
  g.gain.setTargetAtTime(peak * p.sustain, start + attack, 1 / (Math.PI * p.lb));
  g.connect(dest);

  const sources = detunes.map((cents) => {
    const src = ctx.createBufferSource();
    src.buffer = t.voice.buffer;
    src.loop = true;
    src.loopStart = t.voice.loopStart;
    src.loopEnd = t.voice.loopEnd;
    src.playbackRate.value = midiToHz(midi) / p.tune;
    src.detune.value = cents;
    src.connect(g);
    src.start(start);
    return src;
  });

  return {
    release(time) {
      const at = Math.max(time, start + 0.005);
      const rel = p.releaseMs / 1000;
      g.gain.setTargetAtTime(0, at, rel / 4);
      sources.forEach((s) => s.stop(at + rel * 1.5));
    },
  };
}

// Called by the drum scheduler for every step.
function scheduleSynthStep(patternIndex, step, when, stepDur, out) {
  for (const t of seq.synths) {
    for (const n of synthNotes(patternIndex, t)) {
      if (n.step !== step) continue;
      const h = noteOn(t, n.note, when, undefined, out);
      if (h) h.release(when + n.len * stepDur - 0.002);
    }
  }
}

function synthPatternEmpty(i) {
  return seq.synths.every((t) => !(seq.patterns[i]['s' + t.id] || []).length);
}

function onScaleChanged() {
  for (const p of seq.patterns) {
    for (const t of seq.synths) for (const n of p['s' + t.id] || []) n.note = snapToScale(n.note);
  }
  renderKeys();
}

// ---------- live keyboard ----------

const heldKeys = new Map();   // KeyboardEvent.code -> { handle, note, step }

function armedSynth() {
  return seq.synths.find((t) => t.id === keys.armed) || null;
}

function currentStepNow() {
  // Nearest step to "now" for recording, from the scheduler's visual queue.
  const now = getAudioContext().currentTime;
  const stepDur = 60 / seq.bpm / 4;
  const pending = seq.visualQueue.find((v) => v.time >= now - stepDur / 2);
  return pending ? pending : null;
}

function initLiveKeys() {
  const typing = (e) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey;
  document.addEventListener('keydown', (e) => {
    if (typing(e) || e.repeat) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      keys.liveOctave = Math.max(-3, Math.min(3, keys.liveOctave + (e.code === 'KeyX' ? 1 : -1)));
      renderKeysHeader();
      return;
    }
    const t = armedSynth();
    if (!t) return;
    const midi = liveKeyToMidi(e.code, t);
    if (midi === null) return;
    e.preventDefault();
    getAudioContext().resume();
    const handle = noteOn(t, midi, 0);
    let rec = null;
    if (keys.record && seq.playing) {
      const at = currentStepNow();
      if (at) {
        const notes = synthNotes(at.pattern, t);
        const existing = notes.findIndex((n) => n.step === at.step && n.note === midi);
        if (existing >= 0) notes.splice(existing, 1);
        rec = { step: at.step, note: midi, len: 1, pattern: at.pattern, startTime: getAudioContext().currentTime };
        notes.push(rec);
        renderKeys();
      }
    }
    heldKeys.set(e.code, { handle, rec });
  });
  document.addEventListener('keyup', (e) => {
    const held = heldKeys.get(e.code);
    if (!held) return;
    heldKeys.delete(e.code);
    if (held.handle) held.handle.release(getAudioContext().currentTime);
    if (held.rec) {
      const stepDur = 60 / seq.bpm / 4;
      const steps = Math.round((getAudioContext().currentTime - held.rec.startTime) / stepDur);
      held.rec.len = Math.max(1, Math.min(STEPS - held.rec.step, steps));
      delete held.rec.startTime;
      delete held.rec.pattern;
      renderKeys();
    }
  });
}

// ---------- UI ----------

function renderKeysHeader() {
  const oct = document.getElementById('live-octave');
  if (oct) oct.textContent = (keys.liveOctave >= 0 ? '+' : '') + keys.liveOctave;
  document.getElementById('record').classList.toggle('on', keys.record);
}

function renderKeys(patternIndex) {
  const shown = patternIndex !== undefined ? patternIndex : (shownPattern >= 0 ? shownPattern : seq.current);
  const box = document.getElementById('key-rows');
  box.innerHTML = '';
  if (!seq.synths.length) box.append(el('p', { class: 'hint' }, 'No synth rows yet. Add up to three below.'));
  for (const t of seq.synths) box.append(renderSynthRow(t, shown));
  document.getElementById('add-synth').disabled = seq.synths.length >= MAX_SYNTHS;
  renderKeysHeader();
}

function renderSynthRow(t, patternIndex) {
  const inst = SYNTHS[t.type];
  const row = el('div', { class: 'synth' });
  const rerender = () => renderKeys(patternIndex);

  const head = el('div', { class: 'track-head' },
    el('span', { class: 'track-label', style: `border-color:${inst.color}`, title: 'Click to audition',
      onclick: () => { getAudioContext().resume(); const h = noteOn(t, rollNotes(t)[0] + 12, 0); if (h) h.release(getAudioContext().currentTime + 0.5); } }, inst.label),
    sampleSelect(t, () => renderSynth(t)),
    el('button', { class: 'small' + (keys.armed === t.id ? ' on' : ''), title: 'Play this row from the computer keyboard',
      onclick: () => { keys.armed = t.id; rerender(); } }, '⌨'),
    el('button', { class: 'small' + (t.muted ? ' on' : ''), title: 'Mute',
      onclick: () => { t.muted = !t.muted; applyLiveParams(t); rerender(); } }, 'M'),
    el('button', { class: 'small' + (t.open ? ' on' : ''), title: 'Edit sound',
      onclick: () => { t.open = !t.open; rerender(); } }, '⚙'),
    el('button', { class: 'small', title: 'Remove row', onclick: () => { removeSynth(t); rerender(); } }, '×'),
    el('span', { class: 'octave' },
      el('button', { class: 'small', title: 'Octave down', onclick: () => { t.params.octave = Math.max(0, t.params.octave - 1); rerender(); } }, '−'),
      'Oct ' + t.params.octave,
      el('button', { class: 'small', title: 'Octave up', onclick: () => { t.params.octave = Math.min(6, t.params.octave + 1); rerender(); } }, '+')));

  row.append(head);
  if (t.open) row.append(renderParamEditor(t, SYNTH_PARAM_DEFS, SYNTHS, (type) => { setSynthType(t, type); rerender(); }, () => renderSynth(t)));
  row.append(renderRoll(t, patternIndex, inst.color));
  return row;
}

function renderRoll(t, patternIndex, color) {
  const notes = synthNotes(patternIndex, t);
  const pitches = rollNotes(t).reverse();          // high notes on top
  const roll = el('div', { class: 'roll', style: `--c:${color}; grid-template-rows: repeat(${pitches.length}, 14px)` });

  const covering = (midi, step) => notes.find((n) => n.note === midi && step >= n.step && step < n.step + n.len);
  let drag = null;

  pitches.forEach((midi, r) => {
    const isRoot = (midi - keys.root) % 12 === 0;
    roll.append(el('div', { class: 'roll-key' + (isRoot ? ' root' : ''), style: `grid-row:${r + 1}`,
      onpointerdown: () => { getAudioContext().resume(); const h = noteOn(t, midi, 0); if (h) h.release(getAudioContext().currentTime + 0.3); } },
      noteName(midi)));
    for (let s = 0; s < STEPS; s++) {
      const n = covering(midi, s);
      const cls = ['cell'];
      if (s % 4 === 0) cls.push('beat');
      if (isRoot) cls.push('root');
      if (n) cls.push('on');
      if (n && n.step === s) cls.push('start');
      roll.append(el('div', { class: cls.join(' '), 'data-step': s, style: `grid-row:${r + 1}; grid-column:${s + 2}`,
        onpointerdown: (e) => {
          e.preventDefault();
          const hit = covering(midi, s);
          if (hit) { notes.splice(notes.indexOf(hit), 1); renderKeys(patternIndex); updatePatternButtons(); return; }
          const note = { step: s, note: midi, len: 1 };
          notes.push(note);
          drag = note;
          getAudioContext().resume();
          const h = noteOn(t, midi, 0);
          if (h) h.release(getAudioContext().currentTime + 0.2);
          renderRollCells(roll, notes, pitches);
          updatePatternButtons();
        },
        onpointerenter: () => {
          if (!drag || midi !== drag.note) return;
          drag.len = Math.max(1, s - drag.step + 1);
          renderRollCells(roll, notes, pitches);
        } }));
    }
  });
  const endDrag = () => { if (drag) { drag = null; renderKeys(patternIndex); } };
  roll.addEventListener('pointerup', endDrag);
  roll.addEventListener('pointerleave', endDrag);
  return roll;
}

// Repaint just the cell classes while dragging (keeps pointer events intact).
function renderRollCells(roll, notes, pitches) {
  roll.querySelectorAll('.cell').forEach((c) => {
    const r = parseInt(c.style.gridRow, 10) - 1;
    const midi = pitches[r];
    const s = +c.dataset.step;
    const n = notes.find((x) => x.note === midi && s >= x.step && s < x.step + x.len);
    c.classList.toggle('on', !!n);
    c.classList.toggle('start', !!n && n.step === s);
  });
}

function initKeys() {
  const rootSel = document.getElementById('key-root');
  NOTE_NAMES.forEach((n, i) => rootSel.append(el('option', { value: i }, n)));
  rootSel.value = keys.root;
  rootSel.addEventListener('change', () => { keys.root = +rootSel.value; onScaleChanged(); });

  const scaleSel = document.getElementById('key-scale');
  for (const s of Object.keys(SCALES)) scaleSel.append(el('option', { value: s }, s));
  scaleSel.value = keys.scale;
  scaleSel.addEventListener('change', () => { keys.scale = scaleSel.value; onScaleChanged(); });

  const typeSel = document.getElementById('add-synth-type');
  for (const [key, inst] of Object.entries(SYNTHS)) typeSel.append(el('option', { value: key }, inst.label));
  document.getElementById('add-synth').addEventListener('click', () => { addSynth(typeSel.value); renderKeys(); });

  document.getElementById('record').addEventListener('click', () => { keys.record = !keys.record; renderKeysHeader(); });

  initLiveKeys();
  renderKeys();
}
