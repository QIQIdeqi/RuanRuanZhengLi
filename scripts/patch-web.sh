#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/out-web}"
python3 - "$OUT" <<'PY'
from pathlib import Path
import sys
out = Path(sys.argv[1])
html = out / "index.html"
t = html.read_text()
for old in ("<title>LayaProject1</title>", "<title>clear-room</title>"):
    t = t.replace(old, "<title>软软整理</title>")
if "rel='icon'" not in t and 'rel="icon"' not in t:
    t = t.replace("</title>", "</title>\n    <link rel='icon' href='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWklEQVR4nGP4z8Dwn4EIwDiqkL4XZuDAAaMNxFiZ4IipBjFjGDN2+ciZ4QwMnFkxnJjAwKERY2DMAoTWsOjdDI3YnOhtAkPcAUIxG5QSOGFlXAweGIVFAQBQVQkgHFukCKAAAAAElFTkSuQmCC' />", 1)
html.write_text(t)
idx = out / "js" / "index.js"
s = idx.read_text()
s = s.replace('"designWidth":1334,"designHeight":750,"scaleMode":"fixedheight"', '"designWidth":750,"designHeight":1334,"scaleMode":"fixedwidth"')
s = s.replace('"screenMode":"none"', '"screenMode":"vertical"')
s = s.replace('"backgroundColor":"#888888"', '"backgroundColor":"#2c3e50"')
idx.write_text(s)
print("patched", out)
PY
