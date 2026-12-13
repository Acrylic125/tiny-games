# Glide — Underworld

The third course opens above a lava channel beyond Mythril Mine’s portal. Basalt shelves and banks of glowing crystals line the passage. The course has 21 rings, a 14-ring quota and a 106-second par. Seven fire vents shoot across the full width or height of the cave. Their axes pass beside, above or below the guide so the marked route stays flyable at peak pressure.

## Breach and pursuit

A 5.8-second cutscene begins 44 metres before the central steam vent. The camera swings out over the lake as one worm erupts. Its first lunge passes under the rising glider. The geyser lifts the pilot from 10 metres above the lava to 35 metres, returning control at the elevated sixth course node. The score clock pauses for the scene. Desktop and phone pilots keep their normal controls and orientation.

The channel opens onto a 900-metre-wide caldera. Lava pours from the surrounding cliffs into a lake below broken galleries. A fractured sun hangs above the central spire. The spray around each vent is decorative. The tapering molten core determines contact.

The worm overtakes on the right and cuts across the lake, forcing a bank to the left. During the climb it makes twelve passes between the central spire and the outer wall. A red cross marks the pilot’s projected lane based on their radius and altitude when the worm commits. The pilot can then bank away from that lane. Stalling or reversing gives the worm time to close the gap.

The worm follows a single curve through the rock. Each strike updates the part of the curve ahead of the head. The 46 armour segments follow at 6.4-metre intervals measured along that curve. The jaw and armour share a spine for rendering and collision. The worm dives back into the rock near the rim.

## Climbing escape

The guide makes a full turn around the spire, rising 480 metres and weaving between inner and outer lanes. The updraft supplies 631 metres of lift over the turn to offset glide losses. Each physics step applies the difference in lift between the old and new horizontal positions. The previous angle disambiguates the start and end of the loop. Only the encounter step advances this reference, so camera lookahead cannot move the pilot through the course.

After clearing the rim, the pilot flies the last four rings toward the tower. The score clock excludes the geyser cutscene.

The Blender generator in `src/games/glide/blender/underworld.py` builds the rib cage, vents, jaw, armour, ruined arches, grasping hands and tower. Run `node --test src/games/glide/*.test.mjs` for route clearance, flame range, cutscene order, pursuit, steering and reset checks.

## Storm sky and tower

The storm panorama was generated from the supplied Underworld concept art. It contains the bloodshot eye and clouds only. The shader projects it in angular coordinates, stretches the lower clouds toward the horizon and fades the margins into the surrounding sky. The eye stays fixed above the exit.

The twelve galleries and two orders of flying buttresses rise from below the vent to more than 1,100 metres above it. Once the player clears the finish, a 3.8-second camera tilt follows the facade up to the crown. The sky projection rotates around the eye to keep the iris round near the zenith. Blender builds the stepped stone surrounds, mullions, spires and supports and bakes ambient occlusion into the vertex colours. The stone shader adds weathering in world space. The exit sweep shifts the directional shadow map from the glider to the tower.

The pink orb and branching lightning pulse together above the crown. Drifting ash separates the foreground cliffs from the tower. Capture the menu still with `pnpm previews:glide underworld` while the dev server is running.
