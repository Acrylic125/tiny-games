# Tower

Tower uses the Underworld city, storm sky and sanctum. The route follows a single open 350-degree arc, swinging out to 558 metres over the city before diving back toward the stone. The pilot wins by surviving Annihilation and reaching an altitude of 1,336.5 metres within 68 metres of the axis.

## Flight

During the ring climb the glider travels horizontally at 34 m/s. Gravity reduces vertical speed by 14 m/s each second until it reaches a downward speed of 55 m/s. The stick adjusts vertical speed by up to 23 m/s, so holding up cannot sustain a climb. There are 17 score rings. Ring 15 marks the turnaround and launches the glider on the return crossing without awarding extra points. The launch uses the current altitude and the nominal flight time to the next ring. A longer turn costs height. Midpoints on the guide ribbon show the curvature of the flight between rings.

The autopilot uses the same controls, gravity, ring crossings and damage checks as manual flight. It estimates the altitude at the next gate and briefly reverses pitch after the dragon commits.

## Dragon

The pilot faces three cycles of Dragon Breath, Gust and Charge before Annihilation. The dragon forecasts the pilot’s turn and vertical arc in steps of at most 100 ms. The dragon’s glow, wing motion and spell buildup signal the attack without revealing the predicted point. Subsequent turns, dives and ring launches can take the pilot away from the predicted point.

| Attack | Lock after warning | Expected impact after warning |
| --- | ---: | ---: |
| Dragon Breath | 0.70 s | 2.00 s |
| Gust | 1.35 s | 2.35 s |
| Charge | 0.70 s | 3.15 s |

Breath travels from the mouth to the predicted point in 0.55 seconds, then fades. For Gust the dragon banks to the outside flank before releasing a vortex across the flight path. A hit adds a 42 m/s impulse directly toward the tower. Charge leaves trails at the wing tips and a condensation cone around the shoulders. Collision detection sweeps the glider against the moving dragon mesh to catch wing collisions between frames.

## Turnaround

At ring 15 the dragon starts a 30-second cast opposite ring 14. The guide ribbon fades and the marker points back toward the tower. The pilot flies with Glide’s standard unpowered flight model in still air. Banking increases sink, diving builds speed and pulling up too far can stall the glider. The pilot can enter and leave shelter freely.

The countdown runs to completion regardless of cover. At impact the tower core must block the line between dragon and glider. After the blast, flying forward through the lower ring 14 launches the pilot toward ring 15. Crossing ring 15 resumes the climb to ring 16. Revisited rings award no extra points.

## Annihilation cutscene

The pilot and run timer pause for 3.15 seconds on both outcomes. A side view frames the dragon, tower and glider. The spell contracts, then releases a luminous shell, shock rings and sparks. A second spray rebounds from the stone when the shell reaches the wall. The camera restores its chase pose before the flight resumes or the crash is applied.

The dragon’s aura follows the body, tail and wing bones. The glow planes ignore collision raycasts and fade near the camera during a flyby.

Run `node --test src/games/glide/tower.test.mjs` for gravity, launches, attack prediction, camera framing, shelter and complete flights replayed at fixed and variable frame rates.
