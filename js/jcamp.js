// JCAMP-DX time-domain (FID) parser.
// Supports the NTUPLES layout with (X++(R..R)) and (X++(I..I)) pages in AFFN
// (plain ASCII numbers), plus a single-channel ##XYDATA=(X++(Y..Y)) fallback.
// Result: { name, re: Float32Array, im: Float32Array|null, dwell, sampleRate, observeMHz, centerPpm }

const NUMBER_RE = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;

function parseJcampFid(text, fileName) {
  const lines = text.split(/\r?\n/);
  const header = {};
  const channels = {};   // 'R' | 'I' | 'Y' -> number[]
  let current = null;    // channel symbol currently being read

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('##')) {
      current = null;
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(2, eq).trim().toUpperCase();
      const value = line.slice(eq + 1).split('$$')[0].trim();
      if (key === 'DATA TABLE' || key === 'XYDATA') {
        const m = value.match(/\(\s*X\+\+\s*\(\s*([A-Z])\.\.[A-Z]\s*\)\s*\)/i);
        if (!m) throw new Error('Unsupported data table: ' + value);
        current = m[1].toUpperCase();
        channels[current] = [];
      } else if (!(key in header)) {
        header[key] = value;
      }
      continue;
    }
    if (!current || line === '' || line.startsWith('$$')) continue;
    if (/[^\d\s.,;+\-eE]/.test(line)) {
      throw new Error('Compressed (SQZ/DIF/DUP) data is not supported yet');
    }
    const nums = line.match(NUMBER_RE);
    if (!nums) continue;
    const ch = channels[current];
    for (let i = 1; i < nums.length; i++) ch.push(+nums[i]); // first number is the X value
  }

  const re = channels.R || channels.Y;
  if (!re) throw new Error('No FID data found');
  const im = channels.I || null;

  // ##FACTOR lists one factor per NTUPLES column, in ##SYMBOL order.
  const symbols = (header.SYMBOL || '').split(',').map((s) => s.trim().toUpperCase());
  const factors = (header.FACTOR || '').split(',').map(Number);
  const factorFor = (sym) => {
    const i = symbols.indexOf(sym);
    return i >= 0 && factors[i] ? factors[i] : (header.YFACTOR ? +header.YFACTOR : 1);
  };

  const dwell = getDwell(header);
  if (!dwell) throw new Error('Could not determine dwell time');

  return {
    name: header.TITLE || fileName,
    re: scale(re, factorFor(channels.R ? 'R' : 'Y')),
    im: im ? scale(im, factorFor('I')) : null,
    dwell,
    sampleRate: 1 / dwell,
    observeMHz: +header['.OBSERVE FREQUENCY'] || null,
    // Spectrum centre in ppm, if the file says (used only for the spectrum view's axis).
    centerPpm: isFinite(parseFloat(header.$O1P)) ? parseFloat(header.$O1P) : null,
  };
}

function getDwell(h) {
  if (+h.DELTAX > 0) return +h.DELTAX;
  if (+h.$DW > 0) return +h.$DW * 1e-6;          // microseconds
  if (+h.$SWH > 0) return 1 / +h.$SWH;           // Hz
  return null;
}

function scale(values, factor) {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = values[i] * factor;
  return out;
}
