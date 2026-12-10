// The reference pictures for the jump scare's 3D head (head_tripo): the woman of the scare picture
// (assets-src/jumpscare/scream_3.png, the take the page shows) redrawn as a clean bust under even light, from the
// front, both sides and the back, so an image-to-3D model has something it can read. The scare picture itself is a
// wide-angle close-up under one hard flash with hair across the face: none of that survives a 3D model.
// She is bald in them: the head goes under the live hair of the woman in the room.
//   node scripts/proof/21-scare-head-refs.mjs [name ...]       makes the named views (all, if none is named)
// A picture that exists is not made again: to make one again, move it away first (or give a new take: front@2).
// Endpoint: google/nano-banana-3/edit (the newest of that family in fal's list on 2026-12-09). Spend goes to
// docs/proof/spend.md through the shared client.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';

const OUT = 'assets-src/proof/scare3d/refs';
mkdirSync(OUT, { recursive: true });
const MODEL = 'google/nano-banana-3/edit';
const SOURCE = 'assets-src/jumpscare/scream_3.png';

/** A picture as a data URI, as JPEG at most `side` px (the request stays small; the model sees it at about 1K anyway). */
const uri = (file, side = 1280) => `data:image/jpeg;base64,${execFileSync('magick', [file, '-resize', `${side}x${side}>`, '-quality', '92', 'jpeg:-'], { maxBuffer: 1 << 26 }).toString('base64')}`;

const WHO = 'the same actress in the same full practical horror-film make-up: the same face, chalk grey-white waxy skin with fine dark cracks and flaking patches on the forehead, cheeks and round the mouth, deep dark sooty shadows round sunken eyes, heavy dark brows drawn down in rage, clouded milky pale-blue eyes with a tiny pupil, wide open';
const MOUTH = 'Her mouth is stretched unnaturally wide open in a scream, exactly as in the photograph: cracked grey lips, the upper teeth bared, stained dark and chipped, the lower teeth showing, the tongue and the inside of the mouth dark';
// She has no hair in these pictures: on the page her own live hair (strands on springs) lies over this head and
// parts to show the face, and an image-to-3D model turns pictured hair into a helmet.
const BALD = 'For this picture she wears a seamless bald cap made up like the rest of her: her head is completely bald and smooth, with no hair at all anywhere, the scalp and the back of the skull the same chalk grey-white cracked waxy skin as the face, both ears uncovered';
const GOWN = 'Her neck and collarbones are bare, in the same grey-white make-up, and she wears a plain, worn, off-white cotton nightgown with a wide, low, round neckline that sits low on the shoulders';
const LOOK = 'Head, neck and shoulders only, a bust cut off straight across at mid chest, upright and symmetrical, centred, with clear space all round: the top of the skull and both shoulders are inside the picture and nothing is cropped. Photographed with a long lens from far away, so there is no wide-angle distortion and no perspective bulge. Perfectly even, soft, shadowless studio light from all sides, like a photogrammetry scan: no flash, no hard shadows, no rim light, no vignette, no film grain. A plain, flat, uniform mid-grey background. Photorealistic, sharp, a neutral colour photograph. No text, no labels, no border, one figure only.';
const SIDE = (her, edge) => `The first picture is a reference bust of an actress in horror-film make-up and a bald cap; the second is an earlier photograph of her in the same make-up. Make a new picture of exactly the same bust turned a quarter turn, in exact side profile seen from her ${her} side: her nose points to the ${edge} edge of the picture and we see her ${her} ear. It is ${WHO}. ${MOUTH}, seen from the side: the jaw dropped far down, the lips pulled back off the teeth, the profile of the forehead, nose, open mouth and chin clear against the background. ${BALD}. ${GOWN}. The same size in the picture, the same eye height and the same proportions as the first picture. ${LOOK}`;
const QUARTER = (her, edge) => `These two pictures are the front and the ${her} side of one reference bust of an actress in horror-film make-up and a bald cap. Make a new picture of exactly the same bust in three-quarter view, turned 45 degrees so that her nose points toward the ${edge} of the picture, halfway between the two. It is ${WHO}. ${MOUTH}. ${BALD}. ${GOWN}. The same size in the picture as the first picture. ${LOOK}`;

const VIEWS = {
  // The likeness anchor, with her hair: the scare picture straightened and evenly lit. Not given to the 3D model.
  front_hair: {
    from: [SOURCE],
    text: `Redraw this photograph as a clean reference picture for a sculptor. It shows ${WHO}. ${MOUTH}. Show her from straight in front at eye level, her head upright and not tilted, facing the lens squarely, her eyes looking straight into the lens. Her hair is very long, straight, wet and black, parted in the middle and hanging down both sides of her face, with the face itself left completely uncovered. She wears the same plain, worn, off-white cotton nightgown with the small lace collar. ${LOOK}`,
  },
  front: {
    from: ['front_hair', SOURCE],
    text: `The first picture is a reference bust of an actress in horror-film make-up; the second is the photograph it was made from. Make the first picture again, changed in two ways only. First: ${BALD}. Second: ${GOWN}. Everything else stays exactly as it is in the first picture: it is ${WHO}. ${MOUTH}. Seen from straight in front at eye level, her head upright and not tilted, her eyes looking straight into the lens, the same size in the picture. ${LOOK}`,
  },
  left: { from: ['front', 'front_hair'], text: SIDE('left', 'left') },
  right: { from: ['front', 'front_hair'], text: SIDE('right', 'right') },
  back: {
    from: ['front', 'left'],
    text: `These two pictures are the front and the side of one reference bust of an actress in horror-film make-up and a bald cap. Make a new picture of exactly the same bust seen from straight behind: the smooth bald back of her skull in the same chalk grey-white cracked waxy skin, the backs of both ears, the back of the bare neck, and the back of the shoulders in the off-white nightgown with its low neckline. No face is visible and there is no hair at all. The same size in the picture, the same head height and the same shoulder width as the first picture. ${LOOK}`,
  },
  q_left: { from: ['front', 'left'], text: QUARTER('left', 'left') },
  q_right: { from: ['front', 'right'], text: QUARTER('right', 'right') },
};

// The price is by tokens; fal's page gives $35.294 per million image tokens out and $8.823 per million text and
// thinking tokens out. COST is what one 2K picture came to on the first call (see docs/proof/scare3d/tripo/NOTES.md).
const COST = Number(process.env.NB3_COST || 0.16);
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VIEWS);
for (const arg of want) {
  const [name, take] = arg.split('@');
  const view = VIEWS[name];
  if (!view) throw new Error(`no view called ${name}`);
  const file = `${OUT}/${name}${take ? `_take${take}` : ''}.png`;
  if (existsSync(file)) { console.log('have', file); continue; }
  const image_urls = view.from.map((f) => uri(f.includes('/') ? f : `${OUT}/${f}.png`));
  const res = await run(MODEL, { prompt: view.text, image_urls, aspect_ratio: '1:1', resolution: '2K', output_format: 'png', num_images: 1, thinking_level: 'high', safety_tolerance: '6', ...(take ? { seed: 4100 + Number(take) * 17 } : {}) }, { note: `scare head reference: ${name}${take ? ` (take ${take})` : ''}, 2K`, cost: COST });
  const tmp = `${file}.part`;
  writeFileSync(tmp, await get(res.images[0].url));
  renameSync(tmp, file);
  writeFileSync(`${OUT}/${name}${take ? `_take${take}` : ''}.txt`, `${MODEL}\n\n${view.text}\n\nfrom: ${view.from.join(', ')}\n\nthe model's own words: ${res.description || ''}\n`);
  console.log('wrote', file, res.images[0].width, res.images[0].height);
}
