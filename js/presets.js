// Instrument presets (how an FID becomes each drum) and classic pattern presets.

// start:     where to read in the FID (0 = first point, ~0.8+ = mostly noise)
// tune:      Hz the FID's main peak is shifted to
// sweep:     extra Hz at the start of the hit, decaying over sweepMs (kick/tom "boom")
// focus:     0 = whole spectrum; >0 = keep only the main peak, +/- this many Hz
// lb:        exponential line broadening in Hz (bigger = shorter)
// filter*:   live Web Audio biquad filter
const BASE_PARAMS = {
  start: 0, tune: 200, focus: 0, sweep: 0, sweepMs: 40, lb: 10, lengthMs: 300, attackMs: 0,
  filterType: 'none', filterFreq: 2000, filterQ: 0.7, flams: 1, flamMs: 10, vol: 0.8, pan: 0,
};

const INSTRUMENTS = {
  kick:    { label: 'Kick',        color: '#ff5d5d', params: { tune: 50, focus: 40, sweep: 160, sweepMs: 35, lb: 3, lengthMs: 500, filterType: 'lowpass', filterFreq: 250, vol: 1 } },
  snare:   { label: 'Snare',       color: '#ffb84d', params: { start: 0.85, tune: 2500, lb: 6, lengthMs: 250, filterType: 'bandpass', filterFreq: 1800, filterQ: 0.6 } },
  clap:    { label: 'Clap',        color: '#ffd84d', params: { start: 0.85, tune: 2000, lb: 12, lengthMs: 220, filterType: 'bandpass', filterFreq: 1400, filterQ: 1.5, flams: 3, flamMs: 11 } },
  chat:    { label: 'Closed Hat',  color: '#8ee05a', params: { start: 0.8, tune: 9000, lb: 45, lengthMs: 60, filterType: 'highpass', filterFreq: 7000, vol: 0.6 } },
  ohat:    { label: 'Open Hat',    color: '#4dd6a8', params: { start: 0.8, tune: 9000, lb: 5, lengthMs: 450, filterType: 'highpass', filterFreq: 6500, vol: 0.55 } },
  ltom:    { label: 'Low Tom',     color: '#5db4ff', params: { tune: 95, focus: 60, sweep: 50, sweepMs: 80, lb: 5, lengthMs: 450, filterType: 'lowpass', filterFreq: 700 } },
  mtom:    { label: 'Mid Tom',     color: '#6d8dff', params: { tune: 140, focus: 70, sweep: 60, sweepMs: 70, lb: 6, lengthMs: 400, filterType: 'lowpass', filterFreq: 900 } },
  htom:    { label: 'High Tom',    color: '#8d6dff', params: { tune: 210, focus: 80, sweep: 70, sweepMs: 60, lb: 7, lengthMs: 350, filterType: 'lowpass', filterFreq: 1200 } },
  rim:     { label: 'Rim',         color: '#c86dff', params: { tune: 1700, lb: 70, lengthMs: 40, filterType: 'bandpass', filterFreq: 1700, filterQ: 3 } },
  cowbell: { label: 'Cowbell',     color: '#ff6dd6', params: { tune: 560, lb: 12, lengthMs: 250, filterType: 'bandpass', filterFreq: 700, filterQ: 2 } },
  crash:   { label: 'Crash',       color: '#d0d0d0', params: { start: 0.75, tune: 7000, lb: 1.5, lengthMs: 1600, filterType: 'highpass', filterFreq: 4000, vol: 0.5 } },
  ride:    { label: 'Ride',        color: '#a8b0c0', params: { start: 0.5, tune: 5000, lb: 3, lengthMs: 1000, filterType: 'bandpass', filterFreq: 5500, filterQ: 1, vol: 0.5 } },
  shaker:  { label: 'Shaker',      color: '#e0c890', params: { start: 0.8, tune: 6000, lb: 25, attackMs: 8, lengthMs: 90, filterType: 'highpass', filterFreq: 4000, vol: 0.5 } },
};

function instrumentParams(type) {
  return Object.assign({}, BASE_PARAMS, INSTRUMENTS[type].params);
}

// Synth presets. The FID is rendered once as a sustained tone at `tune` Hz
// (main peak isolated to +/- `focus` Hz; focus 0 keeps the whole spectrum),
// then played at other pitches by changing the playback rate.
// lb is the ADSR decay rate in Hz (the line broadening from attack peak to sustain level).
const SYNTH_BASE = {
  tune: 220, focus: 40, attackMs: 5, lb: 3, sustain: 0.7, releaseMs: 150,
  detune: 0, filterType: 'lowpass', filterFreq: 4000, filterQ: 0.7, vol: 0.7, pan: 0, octave: 3,
};

const SYNTHS = {
  bass:  { label: 'Bass',  color: '#ff7a59', params: { tune: 110, focus: 30, attackMs: 2, lb: 4, sustain: 0.6, releaseMs: 80, filterFreq: 900, filterQ: 1.2, vol: 0.9, octave: 2 } },
  lead:  { label: 'Lead',  color: '#59c3ff', params: { tune: 440, focus: 60, attackMs: 5, lb: 2, sustain: 0.75, releaseMs: 150, detune: 8, filterFreq: 4500, octave: 4 } },
  pad:   { label: 'Pad',   color: '#b98cff', params: { tune: 262, focus: 200, attackMs: 300, lb: 0.5, sustain: 0.9, releaseMs: 900, detune: 12, filterFreq: 2500, vol: 0.45, octave: 3 } },
  pluck: { label: 'Pluck', color: '#7ee0a0', params: { tune: 440, focus: 80, attackMs: 1, lb: 8, sustain: 0, releaseMs: 120, filterFreq: 3000, octave: 4 } },
  bell:  { label: 'Bell',  color: '#ffd166', params: { tune: 523, focus: 0, attackMs: 1, lb: 2.5, sustain: 0, releaseMs: 400, filterType: 'highpass', filterFreq: 200, vol: 0.5, octave: 4 } },
};

function synthParams(type) {
  return Object.assign({}, SYNTH_BASE, SYNTHS[type].params);
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const SCALES = {
  'Major':            [0, 2, 4, 5, 7, 9, 11],
  'Minor':            [0, 2, 3, 5, 7, 8, 10],
  'Dorian':           [0, 2, 3, 5, 7, 9, 10],
  'Mixolydian':       [0, 2, 4, 5, 7, 9, 10],
  'Harmonic minor':   [0, 2, 3, 5, 7, 8, 11],
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  'Blues':            [0, 3, 5, 6, 7, 10],
  'Chromatic':        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

// Pattern strings: 16 steps, '-' off, 's' soft, 'x' normal, 'X' accent.
const PATTERN_PRESETS = {
  'Four on the floor': { bpm: 120, swing: 50, tracks: {
    kick:  'X---X---X---X---',
    clap:  '----x-------x---',
    chat:  '--x---x---x---x-' } },
  'House': { bpm: 124, swing: 54, tracks: {
    kick:  'X---X---X---X---',
    clap:  '----x-------x---',
    chat:  's-s-s-s-s-s-s-s-',
    ohat:  '--x---x---x---x-' } },
  'Techno': { bpm: 132, swing: 50, tracks: {
    kick:  'X---X---X---X---',
    rim:   '---x--x----x--x-',
    chat:  'sxsxsxsxsxsxsxsx',
    ohat:  '--x---x---x---x-',
    clap:  '----x-------x---' } },
  'Hip hop': { bpm: 90, swing: 60, tracks: {
    kick:  'X------x-xX-----',
    snare: '----X-------X---',
    chat:  'x-x-x-x-x-x-x-xs' } },
  'Drum and bass': { bpm: 172, swing: 50, tracks: {
    kick:  'X---------X-----',
    snare: '----X--s-s--X--s',
    chat:  'x-x-x-x-x-x-x-x-',
    ride:  '--s---s---s---s-' } },
  'Bossa nova': { bpm: 140, swing: 50, tracks: {
    kick:   'x--xx--xx--xx--x',
    rim:    'x--x--x---x--x--',
    shaker: 'xsssxsssxsssxsss' } },
  'Disco': { bpm: 118, swing: 50, tracks: {
    kick:  'X---X---X---X---',
    snare: '----x-------x---',
    chat:  'x-x-x-x-x-x-x-x-',
    ohat:  '--X---X---X---X-' } },
  'Rock': { bpm: 110, swing: 50, tracks: {
    kick:  'X-------X-x-----',
    snare: '----X-------X---',
    chat:  'x-x-x-x-x-x-x-x-',
    crash: 'x---------------' } },
  'Trap': { bpm: 140, swing: 50, tracks: {
    kick:  'X------x--X-----',
    clap:  '--------X-------',
    chat:  'x-x-x-x-xxx-x-xx',
    ohat:  '--------------x-' } },
  'Dembow': { bpm: 96, swing: 50, tracks: {
    kick:  'X---X---X---X---',
    snare: '---x--x----x--x-',
    chat:  'x-x-x-x-x-x-x-x-' } },
  'Breakbeat': { bpm: 130, swing: 52, tracks: {
    kick:  'X-x-------x-----',
    snare: '----X--s-s--X--s',
    chat:  'x-x-x-x-x-x-x-x-' } },
};
