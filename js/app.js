// Loads FID files and wires the UI together.

const samples = [];

function uniqueName(name) {
  let n = name, k = 2;
  while (samples.some((s) => s.name === n)) n = `${name} (${k++})`;
  return n;
}

async function addFiles(fileList) {
  for (const file of fileList) {
    try {
      const fid = parseJcampFid(await file.text(), file.name);
      fid.name = uniqueName(fid.name);
      analyzeFid(fid);
      fid.buffer = fidToBuffer(fid);
      samples.push(fid);
    } catch (err) {
      console.error(file.name, err);
      alert(file.name + ': ' + err.message);
    }
  }
  renderSampleList();
  onSamplesChanged();
}

function renderSampleList() {
  const list = document.getElementById('sample-list');
  list.innerHTML = '';
  for (const s of samples) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'small';
    btn.textContent = '▶';
    btn.title = 'Play the raw FID';
    btn.addEventListener('click', () => playBuffer(s.buffer));
    const info = document.createElement('span');
    info.textContent = ` ${s.name} (${s.re.length} pts, ${Math.round(s.sampleRate)} Hz, ` +
      `${(s.re.length / s.sampleRate).toFixed(2)} s${s.im ? ', stereo' : ''}, main peak ${Math.round(s.peakHz)} Hz)`;
    li.append(btn, info);
    list.appendChild(li);
  }
}

const dropzone = document.getElementById('dropzone');
document.getElementById('file-input').addEventListener('change', (e) => addFiles(e.target.files));
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('over');
  addFiles(e.dataTransfer.files);
});

initSequencer();
initKeys();
renderDrums();
