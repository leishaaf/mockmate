#!/bin/bash
# Exports every SVG in this folder to a 3200x1800 PNG (2x, sharp on projectors).
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for f in *.svg; do
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
    --window-size=1600,900 --screenshot="$PWD/${f%.svg}.png" "file://$PWD/$f" >/dev/null 2>&1
  echo "rendered ${f%.svg}.png"
done
