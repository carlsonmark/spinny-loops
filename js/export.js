// Render the song (current pattern, or the chain) offline and download it as a WAV file.

function exportOrder() {
  const shown = shownPattern >= 0 ? shownPattern : seq.current;
  if (!seq.chain) return patternIsEmpty(shown) ? [] : [shown];
  const order = [];
  for (let i = 0; i < PATTERN_COUNT; i++) if (!patternIsEmpty(i)) order.push(i);
  return order;
}

async function renderSong(loops) {
  const order = exportOrder();
  if (!order.length) throw new Error('Nothing to export: the pattern is empty.');
  const sampleRate = getAudioContext().sampleRate;
  const stepDur = 60 / seq.bpm / 4;
  const bars = order.length * loops;
  const tail = 3;
  const ctx = new OfflineAudioContext(2, Math.ceil((bars * STEPS * stepDur + tail) * sampleRate), sampleRate);
  const master = buildMasterChain(ctx).bus;

  const inputs = new Map();
  for (const t of [...seq.tracks, ...seq.synths]) {
    const nodes = { filter: ctx.createBiquadFilter(), gain: ctx.createGain(), panner: ctx.createStereoPanner() };
    nodes.filter.connect(nodes.gain).connect(nodes.panner).connect(master);
    applyLiveParams(t, nodes);
    inputs.set(t, nodes.filter);
  }
  const out = { ctx, inputs };

  for (let bar = 0; bar < bars; bar++) {
    const pattern = order[bar % order.length];
    for (let step = 0; step < STEPS; step++) {
      const base = (bar * STEPS + step) * stepDur;
      scheduleStep(pattern, step, base + swingDelay(step, stepDur) + 0.01, stepDur, out);
    }
  }
  return ctx.startRendering();
}

function encodeWav(buffer) {
  const ch = buffer.numberOfChannels, n = buffer.length, rate = buffer.sampleRate;
  const view = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); view.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, ch, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * ch * 2, true); view.setUint16(32, ch * 2, true);
  view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, n * ch * 2, true);
  const chans = [...Array(ch)].map((_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([view], { type: 'audio/wav' });
}

function initExport() {
  const btn = document.getElementById('export');
  btn.addEventListener('click', async () => {
    const loops = Math.max(1, Math.min(16, +document.getElementById('export-loops').value || 1));
    btn.disabled = true;
    btn.textContent = 'Rendering…';
    try {
      const blob = encodeWav(await renderSong(loops));
      const a = el('a', { href: URL.createObjectURL(blob), download: 'spinny-loops.wav' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Export WAV';
    }
  });
}
