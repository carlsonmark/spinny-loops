// A synthetic, computer-generated FID so the app can be tried without NMR files.
// It imitates ethanol in CDCl3 at ~100 MHz: CH3 triplet, CH2 quartet, OH singlet,
// residual CHCl3. No measured data is involved.

function makeDemoFid() {
  const mhz = 100;
  const centerPpm = 4.5;
  const sampleRate = 4000;
  const n = 16384;
  const J = 7;                      // Hz
  const t2 = 0.45;                  // s, T2* for every line

  // [ppm, relative intensity] for each line of each multiplet.
  const multiplet = (ppm, weights, scale) =>
    weights.map((w, i) => [ppm + ((i - (weights.length - 1) / 2) * J) / mhz, w * scale]);
  const lines = [
    ...multiplet(1.22, [1, 2, 1], 3 / 4),
    ...multiplet(3.69, [1, 3, 3, 1], 2 / 8),
    [2.61, 1],
    [7.26, 0.25],
  ];

  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const decay = Math.exp(-t / t2);
    let r = 0, m = 0;
    for (const [ppm, amp] of lines) {
      const ph = 2 * Math.PI * (ppm - centerPpm) * mhz * t;
      r += amp * Math.cos(ph);
      m += amp * Math.sin(ph);
    }
    re[i] = r * decay + rand() * 0.02;
    im[i] = m * decay + rand() * 0.02;
  }

  return {
    name: 'Demo: ethanol (synthetic)',
    re, im,
    dwell: 1 / sampleRate,
    sampleRate,
    observeMHz: mhz,
    centerPpm,
  };
}
