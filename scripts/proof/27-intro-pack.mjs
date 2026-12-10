// Step 27 of the proof, part 5: the intro's graded frames into the clip the page plays.
//
//   node scripts/proof/27-intro-pack.mjs [kbps=1900]
//
// assets-src/proof/intro/png/f0000.png ... -> assets-src/proof/intro/intro.mp4 (H.264 High, 4.0, yuv420p, 24 fps,
// no sound track, two passes at an average rate, the moov atom first) -> proof/assets/intro/clip.js (the mp4 as
// base64 in a module: it arrives wherever the page's scripts do, and plays from a blob: URL, which needs no byte
// ranges from the host). Its budget: the module under 4 MB.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const kbps = Number(process.argv[2] ?? 1900);
const SRC = 'assets-src/proof/intro';
const frames = readdirSync(`${SRC}/png`).filter((n) => /^f\d{4}\.png$/.test(n)).sort();
const n = frames.length;
if (!n || frames[0] !== 'f0000.png' || frames.at(-1) !== `f${String(n - 1).padStart(4, '0')}.png`) throw new Error(`frames are not 0..n-1 without a gap (${n}, ${frames[0]} .. ${frames.at(-1)})`);
const mp4 = `${SRC}/intro.mp4`;
const passlog = join(tmpdir(), `intro-x264-${process.pid}`);
const common = ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', '24', '-i', `${SRC}/png/f%04d.png`, '-an', '-c:v', 'libx264', '-preset', 'veryslow', '-tune', 'film', '-profile:v', 'high', '-level:v', '4.0', '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.8)}k`, '-bufsize', `${kbps * 3}k`, '-g', '48', '-keyint_min', '24', '-x264-params', 'aq-mode=3:aq-strength=0.9:deblock=-1,-1', '-passlogfile', passlog];
const t = Date.now();
execFileSync('ffmpeg', [...common, '-pass', '1', '-f', 'null', '/dev/null'], { stdio: 'inherit' });
execFileSync('ffmpeg', [...common, '-pass', '2', '-movflags', '+faststart', `${mp4}.part.mp4`], { stdio: 'inherit' });
renameSync(`${mp4}.part.mp4`, mp4);
for (const f of readdirSync(tmpdir()).filter((f) => f.startsWith(`intro-x264-${process.pid}`))) rmSync(join(tmpdir(), f), { force: true });
const bytes = readFileSync(mp4);
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mp4]).toString());
const v = probe.streams.find((s) => s.codec_type === 'video');
const seconds = +(n / 24).toFixed(4);
mkdirSync('proof/assets/intro', { recursive: true });
const js = `// Written by scripts/proof/27-intro-pack.mjs: do not edit. The intro (scripts/proof/27-intro.py): an H.264 mp4 as
// base64 (a module, so that it arrives where the page may fetch nothing). proof/intro.js plays it.
export default ${JSON.stringify({ seconds, fps: 24, size: [v.width, v.height], frames: n, mp4: bytes.toString('base64') })};
`;
writeFileSync('proof/assets/intro/clip.js.part', js);
renameSync('proof/assets/intro/clip.js.part', 'proof/assets/intro/clip.js');
const rep = { frames: n, seconds, kbps, mp4Bytes: bytes.length, moduleBytes: statSync('proof/assets/intro/clip.js').size, codec: `${v.codec_name} ${v.profile} L${v.level} ${v.pix_fmt}`, size: [v.width, v.height], bitRate: +probe.format.bit_rate, duration: +probe.format.duration, encodeSeconds: (Date.now() - t) / 1000 };
writeFileSync(`${SRC}/pack.json`, JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep));
