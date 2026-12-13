#!/bin/sh
# Rebuilds glide's GLBs from the Blender scripts. Set BLENDER if `blender` isn't on PATH
# (macOS: BLENDER=/Applications/Blender.app/Contents/MacOS/Blender).
set -e
cd "$(dirname "$0")/../../../.."
BLENDER="${BLENDER:-blender}"
for asset in glider rings; do
  "$BLENDER" -b --factory-startup --python "src/games/glide/blender/$asset.py" -- "public/games/glide/$asset.glb"
done
"$BLENDER" -b --factory-startup --python src/games/glide/blender/moon_base.py -- public/games/glide/moon-base.glb
"$BLENDER" -b --factory-startup --python src/games/glide/blender/mythril_mine.py -- public/games/glide/mythril-mine.glb
"$BLENDER" -b --factory-startup --python src/games/glide/blender/underworld.py -- public/games/glide/underworld.glb
