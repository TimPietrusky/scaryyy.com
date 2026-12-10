// The 3D scan of her face for head_tripo: the four reference busts (scripts/proof/21-scare-head-refs.mjs) given to
// Tripo H3.5 multiview-to-3D, the newest Tripo in fal's list on 2026-12-09. The result is kept as it comes in
// assets-src/proof/scare3d/tripo/<take>/; scripts/proof/21-scare-head-tripo.mjs cleans and packs it.
//   node scripts/proof/21-scare-head-scan.mjs <take> [front left back right]
// The views are named by file in assets-src/proof/scare3d/refs/ (default: front left back right; "-" leaves a slot
// empty, which only the back and the sides may be). A take that exists is not made again.
// Price (fal's page): $0.50 with detailed textures, plus $0.15 for detailed geometry.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';

const MODEL = 'tripo3d/h3.5/multiview-to-3d';
const REFS = 'assets-src/proof/scare3d/refs';
const [take, ...named] = process.argv.slice(2);
if (!take) throw new Error('give the take a name');
const views = named.length ? named : ['front', 'left', 'back', 'right'];
const out = `assets-src/proof/scare3d/tripo/${take}`;
if (existsSync(`${out}/result.json`)) { console.log('have', out); process.exit(0); }
mkdirSync(out, { recursive: true });
const uri = (file) => `data:image/jpeg;base64,${execFileSync('magick', [file, '-resize', '2048x2048>', '-quality', '92', 'jpeg:-'], { maxBuffer: 1 << 26 }).toString('base64')}`;
// Tripo's order is [front, left, back, right]; "left" is taken as HER left side (her nose toward the left edge).
const image_urls = views.filter((v) => v !== '-').map((v) => uri(`${REFS}/${v}.png`));
const body = {
  image_urls,
  geometry_quality: process.env.GEOMETRY || 'detailed',
  texture: true,
  pbr: true,
  texture_quality: process.env.TEXTURE || 'detailed',
  texture_alignment: 'original_image',
  orientation: 'default',
  auto_size: true,
  face_limit: Number(process.env.FACES || 300000),
  model_seed: Number(process.env.SEED || 21),
  texture_seed: Number(process.env.SEED || 21),
};
const cost = 0.3 + { standard: 0.1, detailed: 0.2, extreme: 0.3 }[body.texture_quality] + (body.geometry_quality === 'detailed' ? 0.15 : 0);
const res = await run(MODEL, body, { note: `scare head scan "${take}": ${views.join(', ')}; ${body.geometry_quality} geometry, ${body.texture_quality} texture`, cost, limit: 1500000 });
const keep = { model: MODEL, body: { ...body, image_urls: views }, result: res };
for (const [name, file] of [['model_mesh', res.model_mesh], ['pbr_model', res.model_urls?.pbr_model], ['glb', res.model_urls?.glb], ['base_model', res.model_urls?.base_model], ['preview', res.rendered_image]]) {
  if (!file?.url) continue;
  const ext = (file.file_name || file.url).split('?')[0].split('.').pop().toLowerCase();
  const to = `${out}/${name}.${/^[a-z0-9]{2,5}$/.test(ext) ? ext : 'bin'}`;
  writeFileSync(`${to}.part`, await get(file.url));
  renameSync(`${to}.part`, to);
  console.log('wrote', to);
}
writeFileSync(`${out}/result.json`, JSON.stringify(keep, null, 1));
