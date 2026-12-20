#!/bin/sh
set -e
cd "$(dirname "$0")/.."
BASE="${1:-http://localhost:8765}"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
curl -sf -o /dev/null "$BASE/" || { echo "Nothing at $BASE. Start it: python3 -m http.server 8765" >&2; exit 1; }
mkdir -p docs
shot() {
  "$CHROME" --headless --disable-gpu --hide-scrollbars --virtual-time-budget=5000 \
    --window-size=1280,1000 --screenshot="$PWD/docs/$1.png" "$BASE/$2" 2>/dev/null
}
shot item     '#item/Lattice%20Peony%20Mooncake'
shot recipes  '#'
shot ledger   '#ledger'
shot minmax   '#plans'
shot faq      '#faq'
ls -l docs/*.png
