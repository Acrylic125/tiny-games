# Glide — Underworld

The third course starts at Mythril Mine’s portal. It has 15 rings, an 11-ring quota and a 76-second par. Seven fire vents shoot across the full width or height of the cave. Their axes pass beside, above or below the guide so the marked route stays flyable at peak pressure.

## Breach and pursuit

A 5.8-second cutscene begins 44 metres before the central steam vent. The camera swings out over the lake as one worm erupts. Its first lunge passes under the rising glider. The geyser lifts the pilot from 10 metres above the lava to 35 metres, returning control at the elevated sixth course node. The score clock pauses for the scene. Desktop and phone pilots keep their normal controls and orientation.

One articulated worm follows the pilot, gaining on slow gliders at 24 m/s. It overtakes on the right and sweeps through the walls twice. Each jaw movement continues across the ring plane and into the opposite wall.

## Volcanic pipe

From 760 to 1,760 metres into the course, the updraft adds 480 metres of lift. Each physics step applies the difference in lift between the old and new depths. This keeps the climb consistent at different speeds while leaving yaw, pitch and sink under normal flight physics. The camera and glider angle follow the slope ahead.

The basalt walls narrow to a 21-metre horizontal radius and bend from side to side. The pilot must steer through these bends. The pipe flares open at the rim and the run ends 40 metres beyond it, at the foot of the tower. There is no chasing eye or summit landing.

The Blender generator in `src/games/glide/blender/underworld.py` builds the rib cage, vents, jaw, armour, ruined arches, grasping hands and tower. Run `node --test src/games/glide/*.test.mjs` for route clearance, flame range, cutscene order, pursuit, steering and reset checks.

## Storm sky and tower

The storm panorama was generated from the supplied Underworld concept art. It contains the bloodshot eye and clouds only. The shader projects it in angular coordinates, stretches the lower clouds toward the horizon and fades the margins into the surrounding sky. The eye stays fixed above the exit.

The twelve galleries and two orders of flying buttresses rise from below the vent to more than 1,100 metres above it. Once the player clears the finish, a 3.8-second camera tilt follows the facade up to the crown. The sky projection rotates around the eye to keep the iris round near the zenith. Blender builds the stepped stone surrounds, mullions, spires and supports and bakes ambient occlusion into the vertex colours. The stone shader adds weathering in world space. The exit sweep shifts the directional shadow map from the glider to the tower.

The pink orb and branching lightning pulse together above the crown. Drifting ash separates the foreground cliffs from the tower. Capture the menu still with `pnpm previews:glide underworld` while the dev server is running.
