// Step 19 of the proof, the part that costs money: photographs of ruined white cloth, for the dirt on her gown.
//
//   node scripts/proof/19-her-cloth.mjs [take ...]     assets-src/proof/live/cloth/<take>.png  (fal, about 5 cents each)
//
// Cached: a take that is there is not made again. What is asked for is a flat sheet of a costume's cloth as a
// film's wardrobe department breaks it down, photographed straight on, with nothing else in the frame: the
// mud of the hem along the bottom edge, the cleaner cloth at the top. `19-her-dirt.mjs` takes what it gives back
// of the light against clean cloth, makes its two ends meet, and lays its own stains over it.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { run, get } from './fal.mjs';

const DIR = 'assets-src/proof/live/cloth';
mkdirSync(DIR, { recursive: true });
const FLAT = 'The cloth lies perfectly flat and fills the whole frame from edge to edge: no folds, no creases, no seams, no hem, no garment shape, no table or background visible, no hands, no text. Photographed straight down in even, soft, shadowless studio light, sharp, the cotton weave visible.';
const TAKES = {
  a: `A straight-down photograph of one large flat sheet of white cotton nightgown cloth, aged and broken down by a film's wardrobe department for a horror film. The bottom quarter of the sheet is soaked black-brown with wet earth and mud, darkest at the very bottom edge, its upper edge ragged and uneven, with dried brown tide marks and a thin wash of dirty water creeping upward into the white. Above the mud, a scatter of mud splashes of very different sizes. In the middle of the sheet, old dried dark-brown stains with a few thin drips that ran downward, grey soot smudges, and the dragged marks of dirty fingers wiped downward. The upper third is still plainly white cotton, only greyed and yellowed and lightly smudged. ${FLAT}`,
  b: `A straight-down photograph of one large flat sheet of old white linen from a costume gown, ruined on purpose by a film's wardrobe department: dragged through wet black earth, left to dry, and never washed. Along the bottom edge the cloth is caked nearly black with dried mud, breaking upward into ragged tongues, brown water stains with dark dried rims, and spatter. Higher up: long vertical streaks of grey grime where dirty water ran down, a few large irregular rust-brown stains long dried, charcoal soot rubbed in with a palm, smeared dirty handprints dragged downward. Between the stains the cloth is still clearly white. Nothing is evenly spread; left and right are different. ${FLAT}`,
};
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TAKES);
await Promise.all(want.map(async (take) => {
  const out = `${DIR}/${take}.png`;
  if (existsSync(out)) return console.log('kept', out);
  const res = await run('fal-ai/flux-2-pro', { prompt: TAKES[take], image_size: { width: 1024, height: 1536 }, output_format: 'png', safety_tolerance: '5' }, { note: `her gown's dirt: ruined cloth, take ${take}, 1024x1536`, cost: 0.06 });
  writeFileSync(out, await get(res.images[0].url));
  console.log('made', out);
}));
