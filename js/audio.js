// Web Audio helpers: turn a parsed FID into a playable AudioBuffer.

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
}

// TODO: resample FID to the context rate, apodize, normalize.
function fidToBuffer(fid) {
  throw new Error('fidToBuffer not implemented yet');
}

function playBuffer(buffer, when) {
  const ctx = getAudioContext();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(when || 0);
}
