// Step 13 of the proof: the programme on the television. A made-up cartoon, all generated, about two minutes
// long before it comes round again: "The Last Hot Bowl". Crude flat paper cut-outs, a rainy city of the future
// lit by signs. Our own characters and our own city: nothing in a prompt, a file name or a picture names or
// copies any real programme or game.
//
//   node scripts/proof/13-show.mjs            the character sheet, then every shot (cached: a file that exists is not made again)
//   node scripts/proof/13-show.mjs sheet      only the sheet
//   node scripts/proof/13-show.mjs 12         only shot 12 (its file removed first, to make it again)
//
// One sheet of the cast is made first and sent with every shot as the reference, so that they stay themselves
// from shot to shot. A shot in which someone talks gets a second picture (the same shot, mouth open) for the
// mouth to flap between. Pictures: fal's FLUX.2 [pro] (text to picture for the sheet; its edit endpoint, which
// takes reference pictures, for the shots). Every call is noted in docs/proof/spend.md.
//
// A shot that was made again after the first run names who is in it (a fifth entry in its line). It is then sent
// a sheet of only those, cut from the cast's sheet, and only they are described: with the whole sheet as the
// reference, Mama Volt turned up in most of the shots she is not in. `ride` adds a picture of what they ride
// (shot 24, which came out well), so that it is the same thing every time. What a shot was before it was made
// again is kept in assets-src/proof/show/before/.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';

const OUT = 'assets-src/proof/show';
mkdirSync(OUT, { recursive: true });
const only = process.argv[2];

const STYLE =
  'Crude flat paper cut-out cartoon, like construction paper shapes glued on card and photographed: flat solid colours, slightly uneven scissor-cut edges, simple shapes, tiny drop shadows under each paper piece, no gradients, no outlines, no 3D. A rainy night city of the future built of paper: tall dark violet towers, glowing magenta, green and orange signs made of plain shapes and squiggles (no letters, no words, no numbers, no logos anywhere), strings of paper lanterns, wet pavement. Wide 16:9 television frame, the picture fills the frame edge to edge.';
// (For a shot that names who is in it: lit panels with nothing on them. "Signs" and "squiggles" came out as writing.)
const STYLE_PLAIN =
  'Crude flat paper cut-out cartoon, like construction paper shapes glued on card and photographed: flat solid colours, slightly uneven scissor-cut edges, simple shapes, tiny drop shadows under each paper piece, no gradients, no outlines. A rainy night city of the future built of paper: tall dark violet towers with small square lit windows, glowing blank panels of magenta, green and orange light (plain rectangles of colour with nothing on them), strings of round paper lanterns, wet pavement. Wide 16:9 television frame, the picture fills the frame edge to edge.';
// Who is who: where they stand on the sheet (x, width, of its 1344 x 768), and how they are described.
const WHO = {
  pip: [90, 290, 'PIP, a small courier with a tall orange cone-shaped head, one wide teal visor band across it for eyes, a boxy sky-blue poncho and stubby white legs'],
  moth: [385, 260, 'MOTH, a tall thin lavender robot with a flat rectangular head like a toaster, two bent wire antennae, round white eyes and a long red scarf'],
  mama: [650, 360, 'MAMA VOLT, a wide square woman with a tower of green cable hair, a pink apron, small black dot eyes and a huge mouth'],
  thieves: [1010, 310, 'the THIEVES, a flock of small flat grey paper pigeons'],
};
// (Where both ride, the picture sent is shot 9, in which both are on it: sent shot 24, where Pip rides alone, the
// two came out as one figure, Pip in Moth's scarf.)
const PAIR = 'Two separate figures, both clearly in the picture, as in the second reference picture: Pip (small, orange cone head, sky-blue poncho, no scarf) and Moth (tall thin lavender robot with the flat rectangular head; the long red scarf is his alone). They ride the scooter of the second reference picture: a kick scooter whose deck is a long white ironing board, with a thin green frame and handlebar and two small grey wheels.';
const RIDE = 'They ride the scooter of the second reference picture: a kick scooter whose deck is a long white ironing board, with a thin green frame and handlebar and two small grey wheels.';
const CAST =
  'The cast, exactly as on the reference sheet: PIP, a small courier with a tall orange cone-shaped head, one wide teal visor for eyes, a boxy sky-blue poncho and stubby white legs. MOTH, a tall thin lavender robot with a flat rectangular head like a toaster, two bent wire antennae, round white eyes and a long red scarf. MAMA VOLT, a wide square woman with a tower of green cable hair, a pink apron, small black dot eyes and a huge mouth. The THIEVES, flat grey pigeon-shaped drones, each a trapezoid with one propeller on top and one red dot eye.';

// The programme: scene, how long (seconds), who talks (their mouth flaps), how the frame moves, and the shot.
// Cut like television: wide, close, reaction, cutaway.
const SHOTS = [
  // 1. the cart
  [2.6, null, 'in', 'Wide establishing shot: a narrow alley market at night in the rain, Mama Volt\'s little noodle cart with a striped awning and a glowing orange lantern in the middle, steam rising from a pot. Pip and Moth stand in front of it, seen from behind.'],
  [2.4, 'mama', 'still', 'Close shot of Mama Volt behind her cart, leaning forward and holding out one steaming white noodle bowl with a lid in both hands, her huge mouth talking.'],
  [2.0, null, 'in', 'Extreme close-up of the white noodle bowl: on its lid a small round thermometer dial with a needle pointing at a bright red hot zone, steam curling up.'],
  [2.2, 'pip', 'still', 'Close shot of Pip saluting with one stubby arm, the bowl balanced on his cone head, talking confidently.'],
  [2.0, null, 'still', 'Reaction shot: Moth the lavender robot, flat face, antennae drooping, looking worried at the camera.'],
  [2.4, 'mama', 'out', 'Medium shot, only Mama Volt in the frame: she points one thick finger straight at the camera in warning, talking, her cable hair sparking with two little yellow zigzags.'],
  // 2. off they go
  [2.6, null, 'right', 'Wide side view: Pip and Moth ride the ironing-board scooter to the right along a wet street of the paper city, Pip in front gripping the handlebar, Moth standing behind him holding on, his red scarf streaming straight back; a white noodle bowl with a lid is strapped on the back of the board. Paper speed lines.', ['pip', 'moth', 'ride']],
  [2.2, null, 'right', 'Cutaway: paper raindrops and a row of glowing lanterns streaking past, a blurred violet tower wall behind, strong sense of speed. No characters.'],
  [2.2, 'moth', 'still', 'Close two-shot on the scooter: Moth leans over the shoulder of Pip from behind, talking, pointing ahead with one thin arm; Pip hunched over the handlebar, looking ahead. Both large in the frame.', ['pip', 'moth', 'ride']],
  // 3. the jam
  [2.8, null, 'up', 'Very wide shot from below: a huge traffic jam in the sky between the towers, dozens of flat boxy flying cars of many colours stacked in layers bumper to bumper, tiny red tail lights, rain.'],
  [2.0, null, 'still', 'Close shot: a fat green flying car stuck in the jam, its driver a round blob with a tiny hat, honking a little trumpet-shaped horn. Pip\'s scooter squeezed beside it.'],
  [2.2, 'pip', 'still', 'Close-up of Pip alone, groaning, both stubby arms thrown up in the air, his visor tilted like a frown; behind him, out of focus, a wall of stuck flat paper cars of many colours.', ['pip']],
  [2.0, null, 'in', 'Extreme close-up of the thermometer dial on the bowl lid: the needle has dropped from red toward orange.'],
  [2.4, 'moth', 'still', 'Medium shot of Moth alone, large in the frame, a small paper light bulb glowing above his head, his mouth open, talking, pointing down with one thin arm into a dark gap between two towers.', ['moth']],
  [2.4, null, 'down', 'Wide shot: the ironing-board scooter, tilted steeply nose-down, dives into a dark gap between two tall violet towers, with both riders on it: Pip in front, hunched over the handlebar, his orange cone head pointing down; and right behind him on the board Moth, the tall lavender robot, holding on to Pip with both thin arms, his long red scarf flying straight up. Above them the undersides of stuck flat paper cars.', ['pip', 'moth', 'pair']],
  // 4. the laundry level
  [2.8, null, 'right', 'Wide shot: a level of the city full of washing lines strung between the towers, giant paper socks, vests and striped sheets hanging everywhere in the rain, lit green and magenta; Pip and Moth on the ironing-board scooter weave between the washing.', ['pip', 'moth', 'ride']],
  [2.0, null, 'still', 'Close shot: an enormous pink and white striped paper sock has landed over the whole of the cone head of Pip and hangs down over his visor, covering it; he still grips the handlebar of the scooter, riding blind. Washing lines with paper laundry behind him.', ['pip', 'ride']],
  [2.0, null, 'still', 'Reaction shot: Moth hiding his round eyes behind both thin hands.'],
  [2.4, null, 'in', 'Cutaway: on a washing line, a row of five grey pigeon-shaped drones perched like birds, all their red dot eyes turned the same way, looking down at something.'],
  [2.0, null, 'in', 'Extreme close-up: one pigeon drone\'s single red dot eye, and reflected in it a tiny white noodle bowl.'],
  // 5. the theft and the chase
  [2.4, null, 'still', 'Medium shot: three grey paper pigeons swoop down on the back of the ironing-board scooter, one of them lifting a white noodle bowl with a lid in its feet; Pip rides on at the handlebar with a big pink and white striped sock over his whole head, noticing nothing.', ['pip', 'thieves', 'ride']],
  [2.2, 'pip', 'still', 'Close-up of Pip alone, head and shoulders, large in the frame: with one stubby arm he pulls a pink and white striped paper sock off the tip of his orange cone head, his teal visor band wide, his small dark triangle mouth open, shouting. His head is the orange paper cone itself, exactly as on the reference: no skin, no separate face, no round eyes. Behind him, out of focus, washing lines with paper laundry in the rain.', ['pip']],
  [2.8, null, 'right', 'Wide side view over the rooftops at night. In the far upper right, small, a flock of grey paper pigeons flies away carrying a white noodle bowl with a lid between them. On the left, large, the two riders chase them on the ironing-board scooter, riding to the right: Pip in front hunched over the handlebar, Moth standing behind him and pointing at the pigeons with one thin arm, his red scarf streaming back. Rooftop water tanks and antennas below.', ['pip', 'moth', 'thieves', 'pair']],
  [2.2, null, 'right', 'Close shot from the side of Pip alone (orange cone head, teal visor, sky-blue poncho) lying flat over the handlebar of the floating ironing-board scooter at full speed, poncho flapping, rain streaking. Plain dark towers behind with a few glowing shapes, no signs.'],
  [2.0, null, 'up', 'Cutaway: one paper cat sitting on a rooftop looks up, head turned, as small shapes fly past overhead. Dark towers with a few plain glowing rectangles behind, no signs.'],
  [2.4, null, 'still', 'Medium shot: Pip and Moth on the ironing-board scooter scrape along a flat rooftop, knocking over a row of little white paper satellite dishes like dominoes, small yellow paper sparks flying.', ['pip', 'moth', 'ride']],
  [2.2, 'moth', 'still', 'Close-up of Moth talking fast, digging with one hand inside a little door in his own chest.'],
  [2.0, null, 'in', 'Extreme close-up: a thin lavender paper hand holding up one big shiny silver spoon, a white star-shaped glint on it, against a plain blurred dark violet background with soft round lights, no signs.'],
  // 6. the spoon
  [2.4, null, 'still', 'Wide shot: Moth stands up tall on the back of the moving scooter and waves a big shiny silver spoon high over his head, a beam of white light bouncing off it into the sky; Pip drives, hunched at the handlebar.', ['pip', 'moth', 'ride']],
  [2.2, null, 'still', 'Reaction shot: the five pigeon drones in mid-air all frozen, heads turned, red eyes now small hearts, staring at the spoon. The white bowl dangles forgotten from one drone.'],
  [2.4, null, 'right', 'Medium shot: Moth, on the back of the scooter behind Pip, has just thrown the shiny silver spoon away to the right, his thin arm still stretched out; the spoon spins through the air and the grey paper pigeons dive after it in a tumbling pile, letting go of a white noodle bowl with a lid, which falls.', ['pip', 'moth', 'thieves', 'ride']],
  [2.2, null, 'down', 'Close shot: the white noodle bowl falling through the rain, lid still on, turning in the air, plain dark violet towers with small square lit windows behind, no signs.'],
  [2.4, null, 'still', 'Medium shot on the moving scooter, both riders: Pip, the small one with the orange cone head and the sky-blue poncho, leans far out sideways off the board, both stubby arms stretched out, and catches a falling white noodle bowl with a lid in his hands; Moth, the lavender robot, stands on the board behind him and holds him back by the poncho with both thin hands.', ['pip', 'moth', 'pair']],
  [2.0, 'pip', 'still', 'Close-up of Pip alone (the small courier with the tall orange cone-shaped head and one wide teal visor across it, sky-blue poncho) hugging the white bowl, his visor curved like a smile, talking, a single paper tear on his cone.'],
  [2.0, null, 'in', 'Extreme close-up of the thermometer dial on the bowl lid: the needle now at yellow, almost at blue.'],
  // 7. the delivery
  [2.8, null, 'up', 'Very wide shot: one enormously tall thin tower going up through the rain clouds, a single lit orange window at the very top, the tiny scooter spiralling up around it.'],
  [2.2, null, 'still', 'Medium shot: Pip and Moth, soaked and panting, stand in front of a small round orange door at the very top of the tower, clouds below them; Pip holds a white noodle bowl with a lid up proudly in both hands.', ['pip', 'moth']],
  [2.0, null, 'in', 'Close shot: Pip\'s stubby finger pressing a big round green doorbell.'],
  [2.4, null, 'still', 'Medium shot: the round door open; in the doorway stands Mama Volt, now in fluffy pink slippers with a towel wrapped round her cable hair, arms folded.'],
  [2.0, null, 'still', 'Reaction two-shot: Pip and Moth staring, completely blank; Pip\'s visor a flat line, Moth\'s antennae pointing straight up.'],
  [2.2, 'mama', 'still', 'Close shot of Mama Volt taking the bowl, lifting the lid and tasting one noodle from a fork, talking with her mouth full.'],
  [2.0, null, 'in', 'Extreme close-up of the thermometer dial on the lid: the needle resting in the blue cold zone, a tiny paper snowflake beside it.'],
  [2.4, 'mama', 'still', 'Close-up of Mama Volt frowning hugely, saying one short word, the fork pointing at the camera.'],
  [2.2, null, 'still', 'Close shot of Pip alone, ashamed: he has sunk down inside his sky-blue poncho so that only the tip of his orange cone head and his teal visor peep out over its collar; the poncho stands on the ground like a little tent. Behind him a round orange doorway, lit warm from inside.', ['pip']],
  // 8. and round again
  [2.6, null, 'still', 'Medium shot: Mama Volt pulls the towel off; her green cable hair stands up and shoots two yellow lightning zigzags into the bowl in her hand, which glows and steams again.'],
  [2.2, null, 'in', 'Close shot: Mama Volt slurping the hot noodles happily, eyes shut, steam all round her.'],
  [2.4, 'mama', 'still', 'Medium shot: Mama Volt, still chewing, holding out a second identical steaming white bowl with a lid toward the camera with one hand, talking.'],
  [2.6, null, 'out', 'Wide shot from behind: the small backs of Pip and Moth standing side by side on a ledge at the top of the tower, shoulders slumped, Pip holding a steaming white noodle bowl with a lid; far below and in front of them the whole rainy paper city spreads out, violet towers, tiny glowing panels and lanterns.', ['pip', 'moth']],
];

// Shots mended from another shot. Where both ride, asking for the two from the sheet gave one of them alone, time
// after time (23 and 33, three times each). A shot in which both already ride is sent instead, and only what
// differs is asked for: the figures stay as they are. `from` is that shot; the text is the whole request.
const MEND = {
  23: { from: 7, text: 'Keep the two paper cut-out figures and their scooter exactly as they are in this picture: the small one with the orange cone head at the handlebar, the tall lavender robot with the red scarf standing behind him, same shapes, same colours, same size, same place. Three changes only. One: the white bowl on the board is gone. Two: in the sky ahead of them, in the upper corner they are riding toward, a small flock of five flat grey paper pigeons flies away from them, carrying one white noodle bowl with a lid between them. Three: the lavender robot points at the pigeons with one thin arm, and behind the riders the towers are now a low skyline of flat rooftops with paper water tanks and antennas under a dark rainy sky. Same crude flat paper cut-out look. No writing anywhere.' },
  33: { from: 9, text: 'Keep the two paper cut-out figures and their scooter exactly as they are in this picture: the small one with the tall orange cone head in front, the tall lavender robot with the red scarf close behind him, same shapes, same colours, same framing, same background. Two changes only. One: the small one has let go of the handlebar. He stays where he is, his tall orange cone head with its wide teal visor band upright and exactly as large and as tall as it is now, and he holds both stubby sky-blue arms straight out in front of him over the handlebar; resting in his two hands is a white noodle bowl with a lid, which he has just caught out of the air. Two: the lavender robot behind him grips the sky-blue poncho of the small one with both thin hands, holding him back. Same crude flat paper cut-out look. No writing anywhere.' },
  // (26 and 31 have one rider where the shot list says two. Adding the other to the picture as it was did not do,
  // once each: in 26 he took the first one's place, in 31 he came on a scooter of his own and the spoon was gone.
  // Those tries are in before4/. 26 stays as it was (Pip rides alone in 17, 21 and 24 too); 31 is cut closer on
  // Moth in scripts/proof/tv/pack.mjs.)
};
const pad = (n) => String(n).padStart(2, '0');
const dataUri = (file) => `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
writeFileSync(`${OUT}/shots.json`, JSON.stringify(SHOTS.map(([seconds, talks, move, text, cast], i) => ({ n: i + 1, seconds, talks, move, text, ...(cast ? { cast } : {}) })), null, 1));
console.log(`the programme: ${SHOTS.length} shots, ${SHOTS.reduce((n, s) => n + s[0], 0).toFixed(1)} s, ${SHOTS.filter((s) => s[1]).length} with a mouth that flaps`);
if (process.argv.includes('list')) process.exit(0);

// 1. the sheet
const sheet = `${OUT}/sheet.jpg`;
if (!existsSync(sheet)) {
  const prompt = `A character model sheet for a cartoon. ${STYLE.split(' A rainy night')[0]} Four characters standing side by side on a plain pale grey card background, full body, evenly spaced, nothing else. From left to right: ${CAST.replace('The cast, exactly as on the reference sheet: ', '')} No text, no labels, no letters.`;
  const res = await run('fal-ai/flux-2-pro', { prompt, image_size: { width: 1344, height: 768 }, output_format: 'jpeg', safety_tolerance: '5' }, { note: 'television programme: the cast\'s sheet, 1344x768', cost: 0.045 });
  writeFileSync(sheet, await get(res.images[0].url));
  console.log('wrote', sheet);
}
if (only === 'sheet') process.exit(0);

// 2. the shots (three at a time)
const todo = SHOTS.map((s, i) => [i + 1, ...s]).filter(([n]) => !only || Number(only) === n);
const ref = dataUri(sheet);
/** The sheet of only those who are in a shot, cut from the cast's sheet; and what they ride, small. */
function refsFor(cast) {
  mkdirSync(`${OUT}/refs`, { recursive: true });
  const who = cast.filter((c) => WHO[c]);
  const file = `${OUT}/refs/${who.join('_')}.jpg`;
  if (!existsSync(file)) execFileSync('magick', [...who.flatMap((c) => ['(', sheet, '-crop', `${WHO[c][1]}x670+${WHO[c][0]}+30`, '+repage', ')']), '+append', '-quality', '92', file]);
  const urls = [dataUri(file)];
  if (cast.includes('ride')) {
    const ride = `${OUT}/refs/ride.jpg`;
    if (!existsSync(ride)) execFileSync('magick', [`${OUT}/shot_24.jpg`, '-resize', '512x288', '-quality', '90', ride]);
    urls.push(dataUri(ride));
  }
  if (cast.includes('pair')) {
    const pair = `${OUT}/refs/pair.jpg`;
    if (!existsSync(pair)) execFileSync('magick', [`${OUT}/shot_09.jpg`, '-resize', '768x432', '-quality', '90', pair]);
    urls.push(dataUri(pair));
  }
  return urls;
}
async function shot([n, seconds, talks, move, text, cast]) {
  const file = `${OUT}/shot_${pad(n)}.jpg`;
  if (!existsSync(file) && MEND[n]) {
    const res = await run('fal-ai/flux-2-pro/edit', { prompt: MEND[n].text, image_urls: [dataUri(typeof MEND[n].from === 'number' ? `${OUT}/shot_${pad(MEND[n].from)}.jpg` : `${OUT}/${MEND[n].from}`), ...(MEND[n].add ? refsFor([MEND[n].add]) : [])], image_size: { width: 1024, height: 576 }, output_format: 'jpeg', safety_tolerance: '5' }, { note: `television programme: shot ${n}, 1024x576, mended from ${typeof MEND[n].from === 'number' ? `shot ${MEND[n].from}` : 'itself'}`, cost: 0.045 });
    writeFileSync(file, await get(res.images[0].url));
    console.log('wrote', file);
  }
  if (!existsSync(file)) {
    const who = cast ? cast.filter((c) => WHO[c]) : [];
    const prompt = cast
      ? `${STYLE_PLAIN} In this shot, exactly as on the first reference picture: ${who.map((c) => WHO[c][2]).join('; ')}. ${cast.includes('pair') ? `${PAIR} ` : cast.includes('ride') ? `${RIDE} ` : ''}Nobody else is in the picture${cast.includes('mama') ? '' : ': no woman, no green hair, no pink apron'}. THIS SHOT: ${text} No writing anywhere: no letters, no numbers, no characters of any writing system.`
      : `${STYLE} ${CAST} THIS SHOT: ${text} No text of any kind: no letters, no numbers, no characters of any writing system, no subtitles; signs show plain shapes and squiggles only.`;
    const res = await run('fal-ai/flux-2-pro/edit', { prompt, image_urls: cast ? refsFor(cast) : [ref], image_size: { width: 1024, height: 576 }, output_format: 'jpeg', safety_tolerance: '5' }, { note: `television programme: shot ${n}, 1024x576${cast ? ', made again' : ''}`, cost: 0.045 });
    writeFileSync(file, await get(res.images[0].url));
    console.log('wrote', file);
  }
  const flap = `${OUT}/shot_${pad(n)}_b.jpg`;
  if (talks && !existsSync(flap) && !process.argv.includes('noflap')) {
    const who = { pip: 'Pip (the small one with the orange cone head)', moth: 'Moth (the lavender robot)', mama: 'Mama Volt (the wide woman with green cable hair)' }[talks];
    const prompt = `Exactly the same picture, same framing, same paper cut-out shapes, same colours, nothing moved. One change only: the mouth of ${who} is now ${talks === 'mama' ? 'shut in a flat line' : 'a wide open dark oval'}. Everything else identical.`;
    const res = await run('fal-ai/flux-2-pro/edit', { prompt, image_urls: [dataUri(file)], image_size: { width: 1024, height: 576 }, output_format: 'jpeg', safety_tolerance: '5' }, { note: `television programme: shot ${n}, the mouth's other frame`, cost: 0.045 });
    writeFileSync(flap, await get(res.images[0].url));
    console.log('wrote', flap);
  }
}
const queue = [...todo];
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const next = queue.shift();
    try {
      await shot(next);
    } catch (e) {
      console.log(`shot ${next[0]} failed:`, String(e.message || e).slice(0, 300));
    }
  }
}));
