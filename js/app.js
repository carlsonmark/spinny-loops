// Loads FID files, keeps the session in browser storage, and wires the UI together.

const samples = [];
const SESSION_KEY = 'spinny-loops-session';
const EMPTY_SESSION = { app: 'spinny-loops', version: 2, bpm: 120, swing: 50, chain: false, tracks: [], synths: [], patterns: [], synthPatterns: [] };

function uniqueName(name) {
  let n = name, k = 2;
  while (samples.some((s) => s.name === n)) n = `${name} (${k++})`;
  return n;
}

function addSample(fid) {
  fid.name = uniqueName(fid.name);
  analyzeFid(fid);
  fid.buffer = fidToBuffer(fid);
  samples.push(fid);
}

async function addFiles(fileList) {
  for (const file of fileList) {
    try {
      addSample(parseJcampFid(await file.text(), file.name));
    } catch (err) {
      console.error(file.name, err);
      alert(file.name + ': ' + err.message);
    }
  }
  renderSampleList();
  onSamplesChanged();
}

function addDemo() {
  const demo = makeDemoFid();
  if (samples.some((s) => s.name === demo.name)) return;
  addSample(demo);
  renderSampleList();
  onSamplesChanged();
}

function renderSampleList() {
  const list = document.getElementById('sample-list');
  list.innerHTML = '';
  for (const s of samples) {
    const btn = el('button', { class: 'small', title: 'Play the raw FID', onclick: () => playBuffer(s.buffer) }, '▶');
    const info = el('span', { class: 'sample-info' },
      `${s.name} · ${s.re.length} pts · ${Math.round(s.sampleRate)} Hz · ` +
      `${(s.re.length / s.sampleRate).toFixed(2)} s${s.im ? ' · stereo' : ''} · main peak ${Math.round(s.peakHz)} Hz`);
    const canvas = el('canvas', { class: 'fid-spectrum' });
    list.append(el('li', {}, el('div', { class: 'sample-head' }, btn, info), canvas));
    drawFidSpectrum(canvas, s);
  }
}

// ---------- session in browser storage ----------
// Only the tracks/patterns are stored. FID data is never stored, so files must be
// dropped in again after a reload (the tracks remember which file they used).

let lastSaved = null;
function saveSession() {
  try {
    const s = JSON.stringify(serialize());
    if (s !== lastSaved) { localStorage.setItem(SESSION_KEY, s); lastSaved = s; }
  } catch (err) { /* storage unavailable: ignore */ }
}

function restoreSession() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (err) { /* ignore */ }
  if (!data) return;
  try {
    deserialize(data, true);
    const demoName = makeDemoFid().name;
    if ([...data.tracks, ...(data.synths || [])].some((t) => t.sampleName === demoName)) addDemo();
  } catch (err) {
    console.warn('Could not restore session', err);
  }
}

// ---------- wiring ----------

const dropzone = document.getElementById('dropzone');
document.getElementById('file-input').addEventListener('change', (e) => addFiles(e.target.files));
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('over');
  addFiles(e.dataTransfer.files);
});
document.getElementById('demo').addEventListener('click', addDemo);
document.getElementById('reset').addEventListener('click', () => {
  if (confirm('Remove all tracks and patterns?')) deserialize(EMPTY_SESSION, true);
});

initSequencer();
initKeys();
initExport();
renderDrums();
restoreSession();
startLiveSpectrum(document.getElementById('live-spectrum'));
setInterval(saveSession, 2000);
window.addEventListener('pagehide', saveSession);
