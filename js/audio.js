// Web Audio helpers: turn a parsed FID into a playable AudioBuffer.

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
}

// The FID is used at its native rate (1 / dwell time); Web Audio resamples on playback.
// Real channel -> left, imaginary channel -> right (mono if there is no imaginary data).
function fidToBuffer(fid) {
  const ctx = getAudioContext();
  const rate = Math.min(768000, Math.max(3000, Math.round(fid.sampleRate)));
  const chans = fid.im ? [fid.re, fid.im] : [fid.re];
  let peak = 0;
  for (const c of chans) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  const gain = peak > 0 ? 0.9 / peak : 1;

  const buffer = ctx.createBuffer(chans.length, fid.re.length, rate);
  chans.forEach((c, ch) => {
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < c.length; i++) out[i] = c[i] * gain;
  });
  return buffer;
}

function playBuffer(buffer, when) {
  const ctx = getAudioContext();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(when || 0);
  return src;
}
