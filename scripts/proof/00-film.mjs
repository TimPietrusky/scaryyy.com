// Two more frames of the late film Jo has on, so the television can cut between shots of different brightness.
// (The first is the game's own public/tex/gen/film.jpg.) Cached: does nothing while its files exist.
//   node scripts/proof/00-film.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';
const out = 'assets-src/proof/film';
mkdirSync(out, { recursive: true });
const STYLE = 'A still frame from a 1950s colour melodrama, as seen on a television: soft, slightly blurred, muted teal and amber Technicolor, film grain, gentle vignette. No text, no captions, no logos, no recognisable people.';
const SHOTS = {
  night: `${STYLE} Night exterior, very dark: an empty suburban street after rain, one distant street lamp and its reflection on the wet road, deep blue-black shadows, most of the frame nearly black.`,
  day: `${STYLE} Bright daylight interior: a sunlit kitchen window with white net curtains blowing, white sheets on a washing line outside, the frame mostly pale cream and white, high key and airy.`,
  // (The daylight shot came back a pale, tangled overhead view that read as a fault on the screen. The third shot is this one.)
  phone: 'A still frame from a 1950s colour melodrama, as broadcast: a medium close shot of a black rotary telephone on a small hall table beside a table lamp with a pale shade, a woman\'s hand resting on the receiver, patterned wallpaper behind. Clear, simple composition, soft focus, cool muted teal and grey with a little amber from the lamp, mid-tones, film grain. The picture fills the frame edge to edge: no border, no rounded corners, no black bars, no vignette frame. No text, no captions, no logos, no faces.',
};
for (const [name, prompt] of Object.entries(SHOTS)) {
  const file = `${out}/film_${name}.png`;
  if (existsSync(file)) continue;
  const res = await run('fal-ai/flux-2-pro', { prompt, image_size: { width: 1024, height: 576 }, output_format: 'png', safety_tolerance: '5' }, { note: `television film frame (${name}), 1024x576`, cost: 0.03 });
  writeFileSync(file, await get(res.images[0].url));
  console.log('wrote', file);
}
// The model drew the first two stills inside the rounded mask of an old tube, with black round it. The set in the
// room has its own screen: the picture is cut out of that mask.
for (const name of ['night', 'day']) {
  execFileSync('magick', [`${out}/film_${name}.png`, '-crop', '704x396+160+90', '+repage', `${out}/film_${name}_cut.png`]);
}
// And every shot is graded to sit in the room: a little softer and darker than it came, and toward the cold
// white of a television tube, which is also the colour of the light it throws.
// (Flipped top to bottom: the screen's mesh came from the game through glTF, whose pictures run the other way up.
// The two shots added in the first round went on without this, upside down; that was the "garbled" third shot.)
// One palette for the three of them, so that they are three shots of one film on one tube and not three stock
// pictures with three white balances: most of each picture's own colour is taken out, all are washed with the
// same blue-grey, and their blacks are lifted and their whites held to the same range.
const GRADE = ['-flip', '-blur', '0x0.7', '-modulate', '100,50', '-fill', '#7d9db3', '-colorize', '16', '+level', '5%,90%', '-channel', 'R', '-evaluate', 'multiply', '0.86', '-channel', 'G', '-evaluate', 'multiply', '0.95', '-channel', 'B', '-evaluate', 'multiply', '1.04', '+channel'];
for (const [src, name, gain] of [['public/tex/gen/film.jpg', 'a', 0.8], [`${out}/film_night_cut.png`, 'b', 1.15], [`${out}/film_phone.png`, 'c', 0.85]]) {
  execFileSync('magick', [src, '-resize', '704x396!', ...GRADE, '-evaluate', 'multiply', String(gain), `${out}/film_${name}_graded.png`]);
}
