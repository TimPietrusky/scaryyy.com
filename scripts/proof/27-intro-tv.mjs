// Step 27 of the proof, part 1: the television during the intro, frame by frame, as the page's own programme
// (proof/tv.js) has it at that moment of its clock. The page starts the programme's clock when it is made, and
// the intro plays from the same moment, so the set in the intro shows what the live set then goes on showing.
//
//   node scripts/proof/27-intro-tv.mjs [seconds=10] [fps=24] [offset=1.8]
//
// `offset`: how long the page shows black and the title before the clip's first frame (intro.js TITLE).
//
// Writes assets-src/proof/intro/tv.json: per frame the shot, the cell, the part of the sheet on the glass
// (x, y, w, h of the sheet, y down) and the light the set throws (linear RGB; 1, 1, 1 is the white the room was
// rendered under). 27-intro.py reads it.
import { writeFileSync, mkdirSync } from 'node:fs';
import { Television } from '../../proof/tv.js';
import show from '../../proof/assets/tv/show.js';

const seconds = Number(process.argv[2] ?? 10);
const fps = Number(process.argv[3] ?? 24);
const offset = Number(process.argv[4] ?? 1.8);
globalThis.performance ??= { now: () => Date.now() };
const telly = new Television();
const frames = [];
for (let f = 0; f < Math.round(seconds * fps); f++) {
  telly.hold(offset + f / fps);
  const s = telly.frame();
  frames.push({ f, t: +s.t.toFixed(4), shot: s.shot.n, cell: s.cell, flap: s.flap, rect: s.rect.map((v) => +v.toFixed(6)), light: s.light.map((v) => +v.toFixed(4)) });
}
mkdirSync('assets-src/proof/intro', { recursive: true });
const out = { fps, seconds, offset, sheet: { file: `proof/assets/tv/${show.files.full}`, cols: show.cols, rows: show.rows, cell: show.cell }, frames };
writeFileSync('assets-src/proof/intro/tv.json', JSON.stringify(out));
const shots = [...new Set(frames.map((x) => x.shot))];
console.log(`tv.json: ${frames.length} frames, shots ${shots.join(',')}, light range`, Math.min(...frames.map((x) => Math.max(...x.light))).toFixed(3), '..', Math.max(...frames.map((x) => Math.max(...x.light))).toFixed(3));
