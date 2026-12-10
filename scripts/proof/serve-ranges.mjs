// scripts/serve-static.mjs, and it answers byte ranges (206), as a file host does. An <audio> element needs that
// to play a second time in WebKit: scripts/proof/19-sound-check.mjs and 19b-scare-probe.mjs say what happens without.
//   node scripts/proof/serve-ranges.mjs <dir> <port> [host=127.0.0.1] [csp]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
const [dir, port = '8080', host = '127.0.0.1', csp = ''] = process.argv.slice(2);
const root = resolve(dir);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
createServer(async (req, res) => {
  try {
    const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    let file = join(root, p);
    if (!file.startsWith(root)) throw new Error('outside');
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
    if (csp) headers['Content-Security-Policy'] = csp;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (m) {
      const a = m[1] === '' ? body.length - Number(m[2]) : Number(m[1]);
      const b = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
      headers['Content-Range'] = `bytes ${a}-${b}/${body.length}`;
      headers['Content-Length'] = b - a + 1;
      res.writeHead(206, headers).end(body.subarray(a, b + 1));
    } else {
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers).end(body);
    }
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(Number(port), host);
