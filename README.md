# Spinny Loops

A just-for-fun browser groovebox where every sound comes from NMR time-domain data
(free induction decays) instead of regular audio samples.

- Drum machine: add tracks per instrument (kick, snare, hats, toms, ...), each turning an FID
  into a drum hit with NMR-style controls (start point, frequency shift, peak focus,
  line broadening), 16 steps with velocity, patterns A–D with chaining, swing,
  classic preset patterns, and save/load as JSON
- 2–3 melodic keyboard rows (coming soon)
- Load your own JCAMP-DX FID files. They are parsed locally in the browser and never uploaded.

Plain HTML/CSS/JavaScript with no build step. Open `index.html` in a browser, or use the
GitHub Pages site.

No NMR data is stored in this repository.
