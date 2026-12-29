#!/usr/bin/env python3
"""Build swingwater-itch.zip for itch.io.

The repository keeps the browser script in three readable files:
  game.js (core engine, solver, sound, save)
  game-ui.js (game state, input, flow)
  game-render.js (canvas art)
The itch upload must be exactly index.html, style.css, game.js, levels.js,
so this script joins the three scripts into one game.js and drops the two extra
<script> tags from index.html. Entry order and timestamps are fixed so the zip
hash is stable for the same source.
"""
import os
import stat
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'swingwater-itch.zip')
SCRIPTS = ['game.js', 'game-ui.js', 'game-render.js']
OTHER = ['index.html', 'style.css', 'levels.js']
DATE = (2026, 12, 29, 12, 0, 0)


def read(name):
    with open(os.path.join(ROOT, name), 'r', encoding='utf-8') as f:
        return f.read()


def main():
    parts = []
    for name in SCRIPTS:
        text = read(name).rstrip('\n')
        parts.append(text)
    bundle = '\n\n'.join(parts) + '\n'

    html = read('index.html')
    tags = ''.join('<script src="%s"></script>\n' % s for s in SCRIPTS)
    if tags not in html:
        raise SystemExit('index.html does not list the three scripts in order')
    html_bundle = html.replace(tags, '<script src="game.js"></script>\n')

    files = [
        ('index.html', html_bundle.encode('utf-8')),
        ('style.css', read('style.css').encode('utf-8')),
        ('game.js', bundle.encode('utf-8')),
        ('levels.js', read('levels.js').encode('utf-8')),
    ]
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in files:
            info = zipfile.ZipInfo(name, date_time=DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            z.writestr(info, data, compresslevel=9)
    print('wrote', OUT, os.path.getsize(OUT), 'bytes; entries:', ', '.join(n for n, _ in files))


if __name__ == '__main__':
    main()
