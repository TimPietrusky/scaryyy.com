// The television's programme, packed for the page (proof/tv.js plays it).
//
//   node scripts/proof/tv/pack.mjs            the sheet, the numbers, the contact sheets
//   node scripts/proof/tv/pack.mjs look       only the contact sheets, at full size, into docs/proof/tv/
//
// Reads the shots scripts/proof/13-show.mjs made (assets-src/proof/show/: shots.json, shot_NN.jpg, and
// shot_NN_b.jpg where someone talks) and writes
//   proof/assets/tv/show_full.webp   every shot, and every mouth's other frame, on one sheet: 8 columns of 512 x 288
//   proof/assets/tv/show_half.webp   the same at half size, for phones
//   proof/assets/tv/show.js          when each shot starts, how long it runs, how its frame moves, where it is on
//                                    the sheet, and the light it throws on the room (measured from the shot itself)
//   docs/proof/tv/sheet-*.jpg        every shot in order, as it is on the sheet
//
// This is also the cutting room. A shot whose picture has something in it that must not be shown (writing on a
// sign, someone who is not in the scene) is cut closer here, or has those parts laid over from a mended picture
// (EDIT below), and is only made again (13-show.mjs, money) when that does not do.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/proof/show';
const SIGNS = `${SRC}/signs`;
const OUT = 'proof/assets/tv';
const TMP = 'assets-src/proof/tv/pack';
const DOC = 'docs/proof/tv';
for (const d of [OUT, TMP, DOC]) mkdirSync(d, { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const pad = (n) => String(n).padStart(2, '0');

const CW = 512;
const CH = 288;
const COLS = 8;
// Each picture sits a little inside its cell, its last row and column of points repeated outward: the page reads
// the sheet through smaller copies of itself (the screen is small), and nothing of a neighbour may come in.
const GUTTER = 4;
const [IW, IH] = [CW - 2 * GUTTER, CH - 2 * GUTTER];

// The editor's cuts, by shot number.
//   cut      [x, y, w, h] of the 1024 x 576 picture: only this is shown
//   signs    rectangles of it taken from the shot as mended by scripts/proof/tv/signs.mjs (signs that came out as
//            writing, drawn again as plain shapes; in 36, a second scooter that is not in the scene), laid over
//            with a soft edge, on the mouth's other frame too, so that nothing else in the picture changes
//   soft     how soft the edge of what is laid over is (points; 3 if not said)
//   keep     [[x1, y1, x2, y2, width]]: lines inside those rectangles kept as the shot was (19: the wire, which
//            came back a rope)
//   move     how the frame moves, if not as the shot list says
//   fx       'shake' (they are riding: the frame trembles), 'thud' (something lands: one jolt), 'flash' (lightning)
//   flap     false: the mouth's other frame is not used (it came out wrong); 'whole': all of it is used, not
//            only where the mouth is (she is chewing)
//   mouthIn  [x, y, w, h]: the mouth's other frame is used only inside this (its rain and grain came out
//            different all over the picture, and would twinkle)
//   seconds  how long it runs, if not as the shot list says
//   carry    [[x, y, w, h], [x2, y2]]: what is light in that part of the picture (paper birds, a bowl, against a
//            dark sky) is carried to x2, y2, mirrored, and the sky from there is laid where it was (23: the
//            pigeons came out behind the riders; they are put ahead of them)
const EDIT = {
  1: { signs: [[384, 132, 48, 106], [664, 152, 52, 86], [318, 232, 36, 56]] },
  2: { mouthIn: [410, 140, 280, 210], signs: [[192, 84, 96, 370], [108, 266, 84, 198], [732, 40, 106, 324], [856, 276, 78, 178]] },
  4: { cut: [216, 22, 580, 326] },
  7: { move: 'left', fx: 'shake' },
  8: { fx: 'shake' },
  9: { fx: 'shake' },
  10: { cut: [160, 0, 702, 395], signs: [[120, 70, 100, 130], [560, 20, 100, 376], [796, 318, 190, 110], [28, 292, 186, 146]] },
  11: { cut: [20, 196, 568, 320] },
  15: { fx: 'shake' },
  16: { fx: 'shake' },
  17: { fx: 'thud' },
  19: { signs: [[832, 176, 104, 326], [382, 250, 64, 140], [636, 168, 60, 200], [488, 446, 78, 80]], keep: [[800, 420, 960, 403, 16]] },
  21: { fx: 'shake' },
  22: { mouthIn: [320, 170, 380, 250] },
  23: { fx: 'shake', move: 'left', carry: [[650, 4, 340, 196], [34, 4]] },
  24: { fx: 'shake' },
  26: { fx: 'shake' },
  27: { signs: [[80, 0, 254, 170], [70, 180, 264, 180], [700, 0, 150, 250], [820, 195, 204, 150], [700, 250, 130, 120]] },
  29: { fx: 'shake' },
  31: { cut: [220, 80, 790, 444] },
  33: { fx: 'thud' },
  36: { signs: [[566, 242, 116, 122]], soft: 5 },
  39: { signs: [[214, 204, 128, 138], [842, 2, 120, 120]] },
  40: { cut: [120, 95, 420, 236] },
  41: { flap: 'whole' },
  43: { seconds: 2.6 },
  45: { fx: 'flash', signs: [[792, 12, 140, 366]] },
  46: { signs: [[92, 160, 90, 228], [852, 36, 116, 356]] },
  47: { flap: false, signs: [[858, 236, 90, 170]] },
};

// The grade. Sixteen shots were made again after the first run, and came out another kind of picture: lit flat,
// their blacks lifted, a shade more violet, no glow round what is lit. Measured over the city shots of each kind
// (the luma a tenth, a half and nine tenths of the way up: 0.059, 0.200, 0.576 as first made; 0.086, 0.232, 0.671
// made again), they are brought to the first kind here: the blacks set down, the corners darkened as a lens
// darkens them, green up and blue down a little, and a soft glow round the bright panels.
const GRADE = new Set([7, 9, 12, 14, 15, 16, 17, 21, 23, 26, 29, 31, 33, 37, 44, 48]);
const GRADE_ARGS = (process.env.GRADE || '3,103,1.03,0.95,0.34,2.2,0.3').split(',').map(Number);

const shots = JSON.parse(readFileSync(`${SRC}/shots.json`, 'utf8'));
const lookOnly = process.argv[2] === 'look';

// ------------------------------------------------------------------ each shot's frames
/** A source picture with its signs laid over from the mended picture, where the editor says (see `signs`). */
function signed(file, n, tag) {
  const rects = EDIT[n]?.signs;
  if (!rects) return file;
  const out = `${TMP}/s_${pad(n)}${tag}.png`;
  const draw = rects.map(([x, y, w, h]) => `rectangle ${x},${y} ${x + w},${y + h}`).join(' ');
  const keep = (EDIT[n].keep ?? []).flatMap(([x1, y1, x2, y2, width]) => ['-stroke', 'black', '-strokewidth', String(width), '-draw', `line ${x1},${y1} ${x2},${y2}`]);
  run('magick', [file, `${SIGNS}/shot_${pad(n)}.png`, '(', '-size', '1024x576', 'xc:black', '-fill', 'white', '-draw', draw, ...keep, '-blur', `0x${EDIT[n].soft ?? 3}`, '-alpha', 'off', ')', '-composite', out]);
  return out;
}
/** A source picture with what is light in one part of it carried to another (see `carry`). */
function carried(file, n, tag) {
  const c = EDIT[n]?.carry;
  if (!c) return file;
  const [[x, y, w, h], [x2, y2]] = c;
  const t = (name) => `${TMP}/w_${pad(n)}${tag}_${name}.png`;
  // what is carried: lighter than the sky, and a little round it
  run('magick', [file, '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-colorspace', 'gray', '-threshold', '45%', '-morphology', 'dilate', 'disk:6', '-blur', '0x3', '-alpha', 'off', t('mask')]);
  run('magick', ['(', file, '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-flop', ')', '(', t('mask'), '-flop', ')', '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', t('there')]);
  run('magick', ['(', file, '-crop', `${w}x${h}+${x2}+${y2}`, '+repage', '-flop', ')', '(', t('mask'), '-morphology', 'dilate', 'disk:5', '-blur', '0x2', ')', '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', t('sky')]);
  const out = `${TMP}/w_${pad(n)}${tag}.png`;
  run('magick', [file, t('sky'), '-geometry', `+${x}+${y}`, '-compose', 'over', '-composite', t('there'), '-geometry', `+${x2}+${y2}`, '-compose', 'over', '-composite', out]);
  return out;
}
/** A source picture brought to the look of the first run, if it was made again (see GRADE). */
let vignette = null;
function graded(file, n, tag) {
  if (!GRADE.has(n) || process.env.GRADE === 'off') return file;
  const [black, white, green, blue, corner, power, glow] = GRADE_ARGS;
  if (!vignette) {
    vignette = `${TMP}/vignette.png`;
    run('magick', ['-size', '256x144', 'xc:', '-fx', `1-${corner}*pow(hypot((i/w-.5)*2,(j/h-.5)*2)/1.4142,${power})`, '-resize', '1024x576!', vignette]);
  }
  const out = `${TMP}/g_${pad(n)}${tag}.png`;
  run('magick', [file, '-level', `${black}%,${white}%`, '-channel', 'G', '-evaluate', 'multiply', String(green), '-channel', 'B', '-evaluate', 'multiply', String(blue), '+channel',
    '(', '+clone', '-level', '58%,100%', '-blur', '0x16', '-evaluate', 'multiply', String(glow), ')', '-compose', 'screen', '-composite',
    vignette, '-compose', 'multiply', '-composite', out]);
  return out;
}
/** One frame as it goes on the sheet: cut, brought to the cell's inside, its edge repeated outward. */
function cellOf(src, n, tag) {
  const cut = EDIT[n]?.cut;
  const inner = `${TMP}/i_${pad(n)}${tag}.png`;
  run('magick', [src, ...(cut ? ['-crop', `${cut[2]}x${cut[3]}+${cut[0]}+${cut[1]}`, '+repage'] : []), '-filter', 'Lanczos', '-resize', `${IW}x${IH}!`, inner]);
  const out = `${TMP}/c_${pad(n)}${tag}.png`;
  run('magick', [inner, '-virtual-pixel', 'edge', '-set', 'option:distort:viewport', `${CW}x${CH}-${GUTTER}-${GUTTER}`, '-distort', 'SRT', '0', '+repage', out]);
  return { inner, cell: out };
}
/** The mean of a part of a picture ([x, y, w, h] as fractions of it), in linear light. */
function mean(file, [x, y, w, h] = [0, 0, 1, 1]) {
  const crop = `${Math.round(w * IW)}x${Math.round(h * IH)}+${Math.round(x * IW)}+${Math.round(y * IH)}`;
  const txt = run('magick', [file, '-crop', crop, '+repage', '-colorspace', 'RGB', '-resize', '1x1!', '-depth', '16', 'txt:-']).toString();
  return txt.match(/\(([\d.]+),([\d.]+),([\d.]+)/).slice(1, 4).map((v) => Number(v) / 65535);
}
// How the frame moves: the part of the picture that is on the screen at a shot's start and at its end, as
// [centre x, centre y, size] in fractions of the picture. (It goes to the page with the shots; the light is measured over
// exactly what is shown.)
const MOVES = {
  still: [[0.5, 0.5, 1.0], [0.5, 0.5, 0.965]],
  in: [[0.5, 0.5, 1.0], [0.5, 0.5, 0.86]],
  out: [[0.5, 0.5, 0.86], [0.5, 0.5, 1.0]],
  right: [[0.44, 0.5, 0.88], [0.56, 0.5, 0.88]],
  left: [[0.56, 0.5, 0.88], [0.44, 0.5, 0.88]],
  up: [[0.5, 0.56, 0.88], [0.5, 0.44, 0.88]],
  down: [[0.5, 0.44, 0.88], [0.5, 0.56, 0.88]],
};
const windowOf = ([cx, cy, s]) => [cx - s / 2, cy - s / 2, s, s];

const cells = [];
const list = [];
let at = 0;
for (const s of shots) {
  const e = EDIT[s.n] ?? {};
  const fileA = `${SRC}/shot_${pad(s.n)}.jpg`;
  if (!existsSync(fileA)) throw new Error(`shot ${s.n} is missing`);
  const a = cellOf(graded(signed(carried(fileA, s.n, 'a'), s.n, 'a'), s.n, 'a'), s.n, 'a');
  cells.push(a.cell);
  const shot = { n: s.n, at: Math.round(at * 1000) / 1000, seconds: e.seconds ?? s.seconds, move: e.move ?? s.move, a: cells.length - 1, b: -1 };
  if (e.fx) shot.fx = e.fx;
  if (s.talks) shot.talks = s.talks;
  // The mouth's other frame: only where it differs from the shot by much (the mouth), so that nothing else in the
  // picture stirs when it flaps.
  const fileB = `${SRC}/shot_${pad(s.n)}_b.jpg`;
  if (s.talks && e.flap !== false && existsSync(fileB)) {
    let srcB = fileB;
    if (e.flap !== 'whole') {
      const mask = `${TMP}/m_${pad(s.n)}.png`;
      run('magick', [fileA, fileB, '-compose', 'difference', '-composite', '-colorspace', 'gray', '-blur', '0x5', '-level', '4%,10%', '-morphology', 'dilate', 'disk:7', '-blur', '0x4', '-alpha', 'off',
        ...(e.mouthIn ? ['(', '-size', '1024x576', 'xc:black', '-fill', 'white', '-draw', `rectangle ${e.mouthIn[0]},${e.mouthIn[1]} ${e.mouthIn[0] + e.mouthIn[2]},${e.mouthIn[1] + e.mouthIn[3]}`, '-blur', '0x6', '-alpha', 'off', ')', '-compose', 'multiply', '-composite'] : []), mask]);
      srcB = `${TMP}/b_${pad(s.n)}.png`;
      run('magick', [fileA, fileB, mask, '-composite', srcB]);
      shot.mouth = Math.round(Number(run('magick', [mask, '-format', '%[fx:mean*100]', 'info:']).toString()) * 100) / 100;
    }
    const b = cellOf(graded(signed(carried(srcB, s.n, 'b'), s.n, 'b'), s.n, 'b'), s.n, 'b');
    cells.push(b.cell);
    shot.b = cells.length - 1;
    shot.meanB = mean(b.inner);
  }
  const [from, to] = MOVES[shot.move];
  shot.mean0 = mean(a.inner, windowOf(from));
  shot.mean1 = mean(a.inner, windowOf(to));
  shot.meanA = mean(a.inner);
  list.push(shot);
  at += shot.seconds;
}
const seconds = Math.round(at * 1000) / 1000;

// ------------------------------------------------------------------ the contact sheets
{
  const firsts = list.map((s) => `${TMP}/i_${pad(s.n)}a.png`);
  const sheet = (name, files, cols) => {
    const rows = [];
    for (let r = 0; r * cols < files.length; r++) {
      const f = `${TMP}/sheet_row_${r}.png`;
      run('magick', [...files.slice(r * cols, (r + 1) * cols), '+append', '-background', 'black', '-extent', `${cols * IW}x${IH}`, f]);
      rows.push(f);
    }
    run('magick', [...rows, '-append', '-quality', '90', `${DOC}/${name}.jpg`]);
  };
  // every shot in order, at the size it has on the sheet: six across, eight down
  sheet('sheet', firsts, 6);
  // (and the same in four parts of twelve, to read closely)
  for (let p = 0; p < 4; p++) sheet(`sheet-${p + 1}`, firsts.slice(p * 12, p * 12 + 12), 4);
  // the mouths: each talking shot beside its other frame
  const pairs = list.filter((s) => s.b >= 0).flatMap((s) => [`${TMP}/i_${pad(s.n)}a.png`, `${TMP}/i_${pad(s.n)}b.png`]);
  if (pairs.length) sheet('mouths', pairs, 4);
  console.log(`contact sheets: ${DOC}/sheet.jpg (6 x 8, ${6 * IW} x ${8 * IH}), sheet-1..4.jpg, mouths.jpg`);
}
if (lookOnly) process.exit(0);

// ------------------------------------------------------------------ the light each shot throws
// A screen lights a room with the mean of its picture. Each shot's light is its own colour (a little toward
// white: what comes off a wall is never as coloured as the picture), and brighter or darker than the programme's
// middle by how much brighter or darker the shot is, a good deal less than in proportion: a room's light does
// not swing as a picture does. [1, 1, 1] is the white the room was rendered under; the programme's middle sits a
// little under it, where the old film's light was.
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const middle = list.reduce((n, s) => n + lum(s.meanA) * s.seconds, 0) / seconds;
const lightOf = (c) => {
  const l = Math.max(lum(c), 1e-4);
  const level = Math.min(1.9, Math.max(0.35, 0.9 * (l / middle) ** 0.6));
  return c.map((v) => Math.round(((v / l) * 0.82 + 0.18) * level * 1000) / 1000);
};
for (const s of list) {
  s.light = [...lightOf(s.mean0), ...lightOf(s.mean1)];
  // (with the mouth open the picture is a shade different: so is the room)
  if (s.b >= 0) s.flap = Math.round((lum(s.meanB) / Math.max(lum(s.meanA), 1e-4)) * 1000) / 1000;
  delete s.mean0;
  delete s.mean1;
  delete s.meanA;
  delete s.meanB;
}

// ------------------------------------------------------------------ the sheet
const rows = Math.ceil(cells.length / COLS);
const strips = [];
for (let r = 0; r < rows; r++) {
  const strip = `${TMP}/row_${r}.png`;
  run('magick', [...cells.slice(r * COLS, (r + 1) * COLS), '+append', '-background', 'black', '-extent', `${COLS * CW}x${CH}`, strip]);
  strips.push(strip);
}
run('magick', [...strips, '-append', `${TMP}/show.png`]);
// (Each file is written under another name and then given its own: the folder is copied for publishing at any
// moment, and half a file must never be in it. The numbers go in last, after the pictures they describe.)
run('cwebp', ['-quiet', '-q', '80', '-m', '6', '-sharp_yuv', `${TMP}/show.png`, '-o', `${OUT}/.show_full.webp.part`]);
run('cwebp', ['-quiet', '-q', '80', '-m', '6', '-sharp_yuv', '-resize', String((COLS * CW) / 2), String((rows * CH) / 2), `${TMP}/show.png`, '-o', `${OUT}/.show_half.webp.part`]);
const bytes = { full: statSync(`${OUT}/.show_full.webp.part`).size, half: statSync(`${OUT}/.show_half.webp.part`).size };

const show = { title: 'The Last Hot Bowl', seconds, cols: COLS, rows, cell: [CW, CH], gutter: GUTTER, moves: MOVES, files: { full: 'show_full.webp', half: 'show_half.webp' }, bytes, shots: list };
writeFileSync(`${OUT}/.show.js.part`, `// Written by scripts/proof/tv/pack.mjs: do not edit. The television's programme: where each shot is on the sheet,\n// when it starts, how long it runs, how its frame moves, and the light it throws (at its start, at its end).\nexport default ${JSON.stringify(show)};\n`);
renameSync(`${OUT}/.show_full.webp.part`, `${OUT}/show_full.webp`);
renameSync(`${OUT}/.show_half.webp.part`, `${OUT}/show_half.webp`);
renameSync(`${OUT}/.show.js.part`, `${OUT}/show.js`);
console.log(`${list.length} shots, ${cells.length} pictures, ${seconds} s; sheet ${COLS * CW} x ${rows * CH}: full ${(bytes.full / 1048576).toFixed(2)} MB, half ${(bytes.half / 1048576).toFixed(2)} MB; show.js ${(statSync(`${OUT}/show.js`).size / 1024).toFixed(1)} KB`);
console.log(`light: middle ${middle.toFixed(4)}; levels ${list.map((s) => lum(s.light.slice(0, 3)).toFixed(2)).join(' ')}`);
