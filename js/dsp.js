// Signal processing on FIDs: DC removal, peak finding, and drum-hit rendering.

// Called once when a file loads. Adds dcRe/dcIm (baseline offset, estimated from the
// last 10% of the FID where the signal has decayed) and peakHz (strongest spectral peak).
function analyzeFid(fid) {
  const n = fid.re.length;
  const tail = Math.max(1, Math.floor(n * 0.1));
  fid.dcRe = mean(fid.re, n - tail, n);
  fid.dcIm = fid.im ? mean(fid.im, n - tail, n) : 0;
  fid.peakHz = findPeakHz(fid);
}

// Magnitude spectrum for display: `bins` values from -sampleRate/2 to +sampleRate/2,
// with 1 Hz line broadening; each bin keeps the max of the FFT points it covers.
function displaySpectrum(fid, bins) {
  let size = 1;
  while (size < fid.re.length && size < 65536) size <<= 1;
  const re = new Float64Array(size), im = new Float64Array(size);
  const len = Math.min(size, fid.re.length);
  for (let i = 0; i < len; i++) {
    const w = Math.exp(-Math.PI * i * fid.dwell);
    re[i] = (fid.re[i] - fid.dcRe) * w;
    im[i] = fid.im ? (fid.im[i] - fid.dcIm) * w : 0;
  }
  fft(re, im);
  const out = new Float32Array(bins);
  for (let k = 0; k < size; k++) {
    const shifted = (k + size / 2) % size;                 // put negative frequencies first
    const b = Math.floor((shifted * bins) / size);
    out[b] = Math.max(out[b], Math.hypot(re[k], im[k]));
  }
  return out;
}

function mean(a, from, to) {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i];
  return s / (to - from);
}

function findPeakHz(fid) {
  let size = 1;
  while (size < fid.re.length && size < 65536) size <<= 1;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const len = Math.min(size, fid.re.length);
  for (let i = 0; i < len; i++) {
    re[i] = fid.re[i] - fid.dcRe;
    im[i] = fid.im ? fid.im[i] - fid.dcIm : 0;
  }
  fft(re, im);
  let best = 0, bestMag = -1;
  for (let k = 0; k < size; k++) {
    const m = re[k] * re[k] + im[k] * im[k];
    if (m > bestMag) { bestMag = m; best = k; }
  }
  if (best > size / 2) best -= size;          // negative frequencies
  return (best * fid.sampleRate) / size;
}

// In-place iterative radix-2 FFT. re.length must be a power of two.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

// Catmull-Rom cubic interpolation of array a at fractional index x.
function cubicAt(a, x) {
  const n = a.length;
  const i = Math.floor(x), t = x - i;
  const g = (k) => a[k < 0 ? 0 : k >= n ? n - 1 : k];
  const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

// Render a sustainable synth tone from an FID: the (focused) FID is shifted so its main
// peak sits at p.tune Hz, then divided by its own smoothed envelope so the natural T2*
// decay is flattened out. The region [loopStart, loopEnd] is crossfaded so it can loop
// seamlessly for held notes. Returns { data, loopStart, loopEnd } (times in seconds).
function renderSynthVoice(fid, p, outRate) {
  const maxLen = Math.min(2.5, (fid.re.length - 2) * fid.dwell);
  const raw = renderDrum(fid, Object.assign({}, BASE_PARAMS, {
    start: 0, tune: p.tune, focus: p.focus, sweep: 0, lb: 0, lengthMs: maxLen * 1000, flams: 1,
  }), outRate);

  // Slow, zero-phase amplitude envelope (rectify, then a 2 Hz one-pole forwards and
  // backwards). It follows the T2* decay but not the faster beating between
  // neighbouring lines (multiplets), which is kept as part of the sound.
  const a = 1 - Math.exp((-2 * Math.PI * 2) / outRate);
  const env = new Float32Array(raw.length);
  let e = 0;
  const warm = Math.min(raw.length, Math.floor(outRate * 0.1));
  for (let i = 0; i < warm; i++) e += Math.abs(raw[i]) / warm;
  for (let i = 0; i < raw.length; i++) { e += a * (Math.abs(raw[i]) - e); env[i] = e; }
  for (let i = raw.length - 1; i >= 0; i--) { e += a * (env[i] - e); env[i] = e; }
  let peak = 0;
  for (let i = 0; i < raw.length; i++) peak = Math.max(peak, env[i]);

  // Stop where the signal sinks to 10% of its peak (beyond that it's mostly noise).
  let len = raw.length;
  for (let i = 0; i < raw.length; i++) {
    if (env[i] < peak * 0.1) { len = i; break; }
  }
  len = Math.max(Math.floor(outRate * 0.6), len);

  const floor = peak * 0.05;
  const data = new Float32Array(len);
  for (let i = 0; i < len; i++) data[i] = raw[i] / Math.max(env[i], floor);

  // Crossfade the end of the loop into the material just before its start.
  const loopStart = Math.floor(len * 0.3);
  const loopEnd = len - 1;
  const xf = Math.min(Math.floor(outRate * 0.08), loopStart);
  for (let k = 0; k < xf; k++) {
    const w = k / xf;
    const i = loopEnd - xf + k;
    data[i] = data[i] * Math.cos(w * Math.PI / 2) + data[loopStart - xf + k] * Math.sin(w * Math.PI / 2);
  }

  // Normalize on the sustained part; soft-limit any leftover spike in the first moments.
  let m = 0;
  for (let i = Math.floor(outRate * 0.03); i < len; i++) m = Math.max(m, Math.abs(data[i]));
  if (m > 0) for (let i = 0; i < len; i++) data[i] = Math.tanh((data[i] * 0.8) / m);
  return { data, loopStart: loopStart / outRate, loopEnd: loopEnd / outRate };
}

// Render one drum hit from an FID. Steps, all NMR-flavoured:
//  1. read the complex FID from `start` (fraction of its length), resampled to `outRate`
//  2. frequency-shift it so the main peak lands on `tune` Hz, plus a decaying pitch sweep
//     (optionally isolating just the main peak first, see `focus`)
//  3. take the real part, apodize with exponential line broadening `lb` (Hz)
//  4. optional flams (repeats, for claps), then normalize
// Filtering, volume and pan are applied live by Web Audio nodes, not here.
function renderDrum(fid, p, outRate) {
  const n = Math.max(1, Math.round((p.lengthMs / 1000) * outRate));
  const out = new Float32Array(n);
  const ratio = fid.sampleRate / outRate;
  const startIdx = p.start * (fid.re.length - 1);
  const shift = p.tune - fid.peakHz;
  const sweepTau = Math.max(1e-4, p.sweepMs / 1000);
  const attack = Math.max(1, (p.attackMs / 1000) * outRate);
  const fade = Math.min(n, Math.round(0.005 * outRate));
  const dt = 1 / outRate;
  // Focus: isolate the main peak by moving it to 0 Hz and low-pass filtering the
  // complex signal (two one-pole stages) to +/- `focus` Hz, then re-modulating to `tune`.
  const focus = p.focus > 0;
  const a = focus ? 1 - Math.exp((-2 * Math.PI * p.focus) / outRate) : 0;
  let y1r = 0, y1i = 0, y2r = 0, y2i = 0;
  const t0 = startIdx * fid.dwell;
  let phase = 0;

  for (let j = 0; j < n; j++) {
    const x = startIdx + j * ratio;
    if (x >= fid.re.length - 1) break;
    const t = j * dt;
    let re = cubicAt(fid.re, x) - fid.dcRe;
    let im = fid.im ? cubicAt(fid.im, x) - fid.dcIm : 0;
    if (focus) {
      const th = -2 * Math.PI * fid.peakHz * (t0 + t);
      const c = Math.cos(th), s = Math.sin(th);
      const br = re * c - im * s, bi = re * s + im * c;
      y1r += a * (br - y1r); y1i += a * (bi - y1i);
      y2r += a * (y1r - y2r); y2i += a * (y1i - y2i);
      re = y2r; im = y2i;
    }
    let v = re * Math.cos(phase) - im * Math.sin(phase);
    v *= Math.exp(-Math.PI * p.lb * t);
    if (j < attack) v *= j / attack;
    if (j >= n - fade) v *= (n - j) / fade;
    out[j] = v;
    phase += 2 * Math.PI * ((focus ? p.tune : shift) + p.sweep * Math.exp(-t / sweepTau)) * dt;
  }

  let result = out;
  if (p.flams > 1) {
    const gap = Math.round((p.flamMs / 1000) * outRate);
    result = new Float32Array(n + gap * (p.flams - 1));
    for (let k = 0; k < p.flams; k++) {
      const g = k === p.flams - 1 ? 1 : 0.7;
      for (let j = 0; j < n; j++) result[j + k * gap] += out[j] * g;
    }
  }

  let peak = 0;
  for (let j = 0; j < result.length; j++) peak = Math.max(peak, Math.abs(result[j]));
  if (peak > 0) for (let j = 0; j < result.length; j++) result[j] *= 0.9 / peak;
  return result;
}
