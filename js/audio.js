// Web Audio setup and FID -> AudioBuffer conversion for previews.

let audioCtx = null;
let masterBus = null;
let analyser = null;

function getAudioContext() {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
}

// Master bus: gain -> gentle compressor (so stacked hits don't clip) -> output.
// Also used by the WAV exporter with an OfflineAudioContext.
function buildMasterChain(ctx) {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.ratio.value = 4;
  const bus = ctx.createGain();
  bus.gain.value = 0.8;
  bus.connect(comp).connect(ctx.destination);
  return { bus, comp };
}

function getMaster() {
  if (!masterBus) {
    const ctx = getAudioContext();
    const chain = buildMasterChain(ctx);
    masterBus = chain.bus;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.75;
    chain.comp.connect(analyser);
  }
  return masterBus;
}

function getAnalyser() {
  getMaster();
  return analyser;
}

// The FID's native rate (1 / dwell time) varies per file, and browsers only guarantee
// AudioBuffer rates of 8-96 kHz, so we resample to the audio device rate ourselves.
// Real channel -> left, imaginary channel -> right (mono if there is no imaginary data).
function fidToBuffer(fid) {
  const ctx = getAudioContext();
  const chans = fid.im ? [fid.re, fid.im] : [fid.re];
  let peak = 0;
  for (const c of chans) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  const gain = peak > 0 ? 0.9 / peak : 1;

  const ratio = fid.sampleRate / ctx.sampleRate;   // input samples per output sample
  const outLen = Math.max(1, Math.floor((fid.re.length - 1) / ratio));
  const buffer = ctx.createBuffer(chans.length, outLen, ctx.sampleRate);
  chans.forEach((c, ch) => {
    const out = buffer.getChannelData(ch);
    for (let j = 0; j < outLen; j++) out[j] = gain * cubicAt(c, j * ratio);
  });
  return buffer;
}

function playBuffer(buffer, when) {
  const ctx = getAudioContext();
  ctx.resume();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(getMaster());
  src.start(when || 0);
  return src;
}
