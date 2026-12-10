// like scripts/serve-static.mjs, but logs every path served
import { createServer } from 'node:http';
import { readFile, stat, appendFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
const [dir, port, log, csp = ''] = process.argv.slice(2);
const root = resolve(dir);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try {
    let file = join(root, p);
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (csp) headers['Content-Security-Policy'] = csp;
    res.writeHead(200, headers).end(body);
    await appendFile(log, `200 ${p}\n`);
  } catch { res.writeHead(404).end('not found'); await appendFile(log, `404 ${p}\n`); }
}).listen(Number(port), '127.0.0.1');
