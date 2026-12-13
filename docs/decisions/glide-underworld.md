# Glide — Underworld

The third course starts at Mythril Mine’s portal. It has 17 rings, an 11-ring quota and an 82-second par. Seven fire vents shoot across the full width or height of the cave. Their axes pass beside, above or below the guide so the marked route stays flyable at peak pressure.

## Breach and pursuit

A 5.8-second cutscene begins 44 metres before the central steam vent. The camera swings out over the lake as one worm erupts. Its first lunge passes under the rising glider. The geyser lifts the pilot from 10 metres above the lava to 35 metres, returning control at the elevated sixth course node. The score clock pauses for the scene. Desktop and phone pilots keep their normal controls and orientation.

One articulated worm follows the pilot, gaining on slow gliders at a pursuit speed of 24 m/s. It overtakes on the right and bores through the tunnel walls six times. The attacks follow distance along the flight line to leave the marked lanes open at different speeds. After its retreat a smaller eye crosses the cave walls. The pilot lands on a mountain above six stepped neighborhoods. One tower holds the blue orb.

The Blender generator in `src/games/glide/blender/underworld.py` builds the rib cage, vents, jaw, armour, bridges, cliff dwellings and tower. Run `node --test src/games/glide/*.test.mjs` for route clearance, flame range, cutscene order, pursuit and reset checks.

## Storm sky

The built-in imagegen tool restyled the previous sky texture for `public/games/glide/storm-eye.webp`. The game projects it in angular coordinates, animates the pupil and uses a crop on the cave eye. The final editing prompt follows.

> Restyle this existing panoramic fantasy game sky texture in a more minimal, stylized low-poly art direction. Keep the exact same wide 2.4:1 framing, single central eye and pupil size and color placement. Keep the black circular pupil perfectly centered, blazing amber iris, crescent highlight, sweeping clouds as the upper and lower eyelids, amber light through navy and burgundy clouds, luminous light shafts. Match a stylized, faceted 3D flying game. Replace fine photoreal textures with big chunky hand-painted angular cloud shapes in broad simplified planes, restrained palette of flat shadow shapes and softly graded light. Dramatic depth, eerie, painterly and designed, no microdetail, no photorealism, no pixelation or blur. Keep the iris expressive with a few broad radial tapered gold streaks. No symbols or drawn outline. Only sky edge to edge, no buildings, no tower, no landscape, no text.
