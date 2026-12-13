#!/bin/sh
# Rebuilds PolyGone Wrong's GLBs and HUD icons from the Blender scripts. Set BLENDER if `blender` isn't on PATH
# (macOS: BLENDER=/Applications/Blender.app/Contents/MacOS/Blender). Pass asset names to rebuild only those GLBs.
set -e
cd "$(dirname "$0")/../../../.."
BLENDER="${BLENDER:-blender}"
DIR=src/games/polygone-wrong/blender
OUT=public/games/polygone-wrong
"$BLENDER" -b --factory-startup --python "$DIR/assets.py" -- "$OUT" "$@"
"$BLENDER" -b --factory-startup --python "$DIR/render.py" -- icons "$OUT" "$OUT/icons" carrot stone wood copper pickaxe axe berries clay iron
# Build menu tiles (level-1 tiers only), used by placement.ts.
"$BLENDER" -b --factory-startup --python "$DIR/render.py" -- icons "$OUT" "$OUT/icons/builds" wall spikes turret ballista carrot-farm workbench
