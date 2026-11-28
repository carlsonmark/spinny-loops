// Web Audio helpers: turn a parsed FID into a playable AudioBuffer.

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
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
  chans.forEach((c, ch) => resampleCubic(c, buffer.getChannelData(ch), ratio, gain));
  return buffer;
}

// Catmull-Rom cubic interpolation. Fine for upsampling; when downsampling
// (dwell time shorter than the device period) it may alias slightly.
function resampleCubic(input, out, ratio, gain) {
  const n = input.length;
  const at = (i) => input[i < 0 ? 0 : i >= n ? n - 1 : i];
  for (let j = 0; j < out.length; j++) {
    const x = j * ratio;
    const i = Math.floor(x);
    const t = x - i;
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    out[j] = gain * (p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))));
  }
}

function playBuffer(buffer, when) {
  const ctx = getAudioContext();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(when || 0);
  return src;
}
