// Wires the UI together.

const samples = [];

function addFiles(fileList) {
  for (const file of fileList) {
    file.text().then((text) => {
      try {
        const fid = parseJcampFid(text, file.name);
        fid.buffer = fidToBuffer(fid);
        samples.push(fid);
        renderSampleList();
      } catch (err) {
        console.error(file.name, err);
        alert(file.name + ': ' + err.message);
      }
    });
  }
}

function renderSampleList() {
  const list = document.getElementById('sample-list');
  list.innerHTML = '';
  for (const s of samples) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.textContent = '▶';
    btn.addEventListener('click', () => playBuffer(s.buffer));
    const info = document.createElement('span');
    info.textContent = ` ${s.name} (${s.re.length} pts, ${Math.round(s.sampleRate)} Hz, ` +
      `${(s.re.length / s.sampleRate).toFixed(2)} s${s.im ? ', stereo' : ''})`;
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
