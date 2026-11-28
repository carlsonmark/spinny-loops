// Spectrum views: a small NMR spectrum per loaded FID, and a live view of the output.

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Draws an FID's spectrum NMR-style: high ppm (high frequency) on the left.
// Uses a ppm axis when the file gives observe frequency and centre, otherwise Hz.
function drawFidSpectrum(canvas, fid) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  if (!fid.spectrum) fid.spectrum = displaySpectrum(fid, 1024);
  const spec = fid.spectrum;
  const axisH = 14;
  let max = 0;
  for (const v of spec) max = Math.max(max, v);

  g.strokeStyle = cssVar('--accent');
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < spec.length; i++) {
    const x = w - (i / (spec.length - 1)) * w;              // reversed axis
    const y = (h - axisH) - (spec[i] / max) * (h - axisH - 2);
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();

  // Axis labels
  g.fillStyle = cssVar('--muted');
  g.font = '10px system-ui, sans-serif';
  g.textAlign = 'center';
  const halfSw = fid.sampleRate / 2;
  const ppmAxis = fid.observeMHz && fid.centerPpm !== null && fid.centerPpm !== undefined;
  const toX = (hz) => w - ((hz + halfSw) / (2 * halfSw)) * w;
  if (ppmAxis) {
    const lo = fid.centerPpm - halfSw / fid.observeMHz;
    const hi = fid.centerPpm + halfSw / fid.observeMHz;
    const step = niceStep((hi - lo) / 6);
    for (let p = Math.ceil(lo / step) * step; p <= hi; p += step) {
      g.fillText(+p.toFixed(2) + '', toX((p - fid.centerPpm) * fid.observeMHz), h - 2);
    }
    g.textAlign = 'right';
    g.fillText('ppm', w - 2, 10);
  } else {
    const step = niceStep(halfSw / 3);
    for (let f = Math.ceil(-halfSw / step) * step; f <= halfSw; f += step) g.fillText(f + '', toX(f), h - 2);
    g.textAlign = 'right';
    g.fillText('Hz', w - 2, 10);
  }
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}

// Live output spectrum (log frequency axis, 30 Hz to 16 kHz).
function startLiveSpectrum(canvas) {
  const analyser = getAnalyser();
  const data = new Uint8Array(analyser.frequencyBinCount);
  const nyquist = getAudioContext().sampleRate / 2;
  const fMin = 30, fMax = 16000;

  function frame() {
    requestAnimationFrame(frame);
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    analyser.getByteFrequencyData(data);
    const bars = Math.floor(w / 4);
    g.fillStyle = cssVar('--accent');
    for (let b = 0; b < bars; b++) {
      const f0 = fMin * Math.pow(fMax / fMin, b / bars);
      const f1 = fMin * Math.pow(fMax / fMin, (b + 1) / bars);
      const k0 = Math.floor((f0 / nyquist) * data.length);
      const k1 = Math.max(k0 + 1, Math.floor((f1 / nyquist) * data.length));
      let v = 0;
      for (let k = k0; k < k1 && k < data.length; k++) v = Math.max(v, data[k]);
      const bh = (v / 255) * h;
      g.fillRect(b * 4, h - bh, 3, bh);
    }
  }
  frame();
}
