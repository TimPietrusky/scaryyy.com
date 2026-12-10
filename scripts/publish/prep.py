"""Prepare a publish of the living-room proof from a snapshot.
  python3 prep.py <snapshot_dir> <request_log...> -- <published_copy_dir> <page_out.html> [apply]
Writes the page fragment from the snapshot's index.html and prints the files the browsers asked for that are new
or changed against the copy of what is published, as the `files` map for the Artifact tool. With apply, copies them
into the published copy."""
import hashlib, json, os, re, shutil, sys
a = sys.argv[1:]; cut = a.index('--'); snap, logs = a[0], a[1:cut]; R, page = a[cut + 1], a[cut + 2]; apply = len(a) > cut + 3
t = open(f'{snap}/index.html').read()
body = t[re.search(r'<body[^>]*>', t).end():t.index('</body>')]
frag = ('<title>Scary Game Room Proof</title>\n<style>\n  /* A single dark look: the room is shown at night. */\n  :root { color-scheme: dark; }\n'
        '  html, body { height: 100%; margin: 0; background: #05070c; }\n</style>\n<link rel="stylesheet" href="style.css">\n' + body.strip() + '\n')
open(page, 'w').write(frag)
need = set()
for log in logs:
    need |= {l.split(' ', 1)[1].strip().lstrip('/').split('?')[0] for l in open(log) if l.startswith('200')}
need = {p for p in need if p and p != 'index.html' and not p.endswith('/') and os.path.isfile(f'{snap}/{p}')}
h = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
up = [p for p in sorted(need) if not os.path.exists(f'{R}/{p}') or h(f'{R}/{p}') != h(f'{snap}/{p}')]
size = lambda ps: sum(os.path.getsize(f'{snap}/{p}') for p in ps)
big = [p for p in need if os.path.getsize(f'{snap}/{p}') > 14.5e6]
print('needed', len(need), round(size(need) / 1e6, 2), 'MB; to upload', len(up), round(size(up) / 1e6, 2), 'MB; over 14.5 MB:', big)
gone = sorted(p for p in (os.path.relpath(os.path.join(d, f), R) for d, _, fs in os.walk(R) for f in fs) if p != 'index.html' and p not in need)
print('published but no longer asked for', len(gone), gone[:40])
print(json.dumps({p: p for p in up}, separators=(',', ':')))
if apply:
    for p in up:
        os.makedirs(os.path.dirname(f'{R}/{p}') or R, exist_ok=True); shutil.copyfile(f'{snap}/{p}', f'{R}/{p}')
    shutil.copyfile(f'{snap}/index.html', f'{R}/index.html'); print('applied to', R)
