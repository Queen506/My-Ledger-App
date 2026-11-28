#!/bin/sh
# Usage: sh tests/run.sh
# Builds tests/build/ from public/ (index.html + app.js) plus the Firebase mocks, runs headless Chrome,
# prints PASS/FAIL lines. Firebase is swapped for in-memory mocks via an import map: real Firestore is never touched.
H="$(cd "$(dirname "$0")" && pwd)"
P="$H/../public"
B="$H/build"
mkdir -p "$B"
cp "$P/app.js" "$H"/mock-*.js "$H/tests.js" "$B/"
python - "$P/index.html" "$H/head.html" "$B/index.html" <<'PY'
import sys
src = open(sys.argv[1], encoding='utf-8').read()
src = src.replace('<head>', '<head>\n' + open(sys.argv[2], encoding='utf-8').read(), 1)
tag = '<script type="module" src="app.js"></script>'
assert tag in src
open(sys.argv[3], 'w', encoding='utf-8').write(src.replace(tag, tag + '\n<script type="module" src="tests.js"></script>'))
PY
python -m http.server 8765 --bind 127.0.0.1 --directory "$B" >/dev/null 2>&1 &
SRV=$!
sleep 1
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --no-first-run --user-data-dir="$B/chrome-profile" --virtual-time-budget=20000 --dump-dom http://127.0.0.1:8765/index.html 2>/dev/null > "$B/dom.html"
kill $SRV
PYTHONIOENCODING=utf-8 python -c "import re,sys;s=open(sys.argv[1],encoding='utf-8').read();m=re.search(r'<pre id=\"__results\">(.*?)</pre>',s,re.S);r=m.group(1) if m else 'NO RESULTS';print(r);print('TOTAL pass=%d fail=%d'%(r.count('PASS '),r.count('FAIL ')))" "$B/dom.html"
