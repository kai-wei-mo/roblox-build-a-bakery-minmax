#!/bin/sh
set -e
cd "$(dirname "$0")/.."
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless --disable-gpu --hide-scrollbars --virtual-time-budget=5000 \
  --window-size=1200,630 --screenshot="$PWD/assets/site/og.png" "file://$PWD/tools/og.html"
"$CHROME" --headless --disable-gpu --hide-scrollbars \
  --window-size=180,180 --screenshot="$PWD/assets/site/apple-touch-icon.png" "file://$PWD/tools/icon.html"
