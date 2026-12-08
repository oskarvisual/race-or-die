# RACE OR DIE - Progress

**Race hard. Crash harder.**

A miniature arcade racing game for the browser, built with Phaser 3,
Matter.js, TypeScript and Vite.

---

## Status

Everything in the brief is implemented and verified. The game runs from
the main menu, all three circuits are playable, all eight car colours
work, the lap count can be set from one to five, the traffic light
counts down and disappears, the camera stays top-down, the vehicles
collide, the dynamic tyres and cones react, grass and sand change how a
car drives, the AI opponents complete laps, the checkpoints stop a lap
being cut, the positions update, the minimap tracks every car, all
three modes have working victory conditions, the results are shown, and
a race can be restarted without reloading the page.

| Area | State |
| --- | --- |
| Project scaffold, Vite + TypeScript + Vitest | Done |
| Asset pipeline (Blender sprite rendering, shadows, audio synthesis) | Done |
| Track extraction (surface map, racing line, checkpoints, barriers) | Done |
| Vehicle controller, arcade handling, drifting | Done |
| Main menu, race setup screen | Done |
| Classic Race mode | Done |
| Race HUD (position, laps, minimap, speed, timers, notifications) | Done |
| Traffic light countdown in world space | Done |
| AI opponents | Done |
| Keyboard, gamepad and touch input | Done |
| Dynamic objects (tyres, cones) | Done |
| Tow Rush mode | Done |
| Knockout mode | Done |
| Results screen | Done |
| Pause menu and settings screen | Done |
| Audio system | Done |
| Visual effects (skid marks, smoke, dust, sparks, confetti) | Done |
| Automated tests (49) | Done |
| Production build | Done |

---

## Completed features

### Assets

- **Vehicle sprites.** The Kenney `sedan-sports` car is rendered from its
  GLB with Blender 5.3 into eight colour variants. The model was picked
  from the kit with `tools/compare_cars.py`, which renders them side by
  side; the sedan sports has the clean bodywork and the glass that read
  well from directly above. The recolouring
  happens at the *texture atlas* level: the painted bodywork swatches are
  replaced in a clone of `colormap.png`, so the tyres stay black, the
  glass stays clear and the headlights keep their own colour. A global
  tint is never applied.
- **Soft contact shadows.** EEVEE's shadow catcher is unreliable across
  Blender versions, so the shadow is generated from the sprite's own
  alpha channel by `tools/make_shadows.py`: the silhouette is squashed,
  blurred, offset down-right and tinted black.
- **Environment props.** The concrete barrier, traffic cone, tyre stack,
  pine tree and deciduous tree are rendered the same way, with the same
  studio light rig and the same top-down camera, so all the sprites share
  one look.
- **Audio.** No third-party audio is used. Every sound is synthesised
  from scratch by `tools/generate_audio.py`: engine, drift, accelerate,
  brake, collision, tyre impact, countdown beeps, race start, final lap,
  victory and menu click.
- **Format.** The sprites and the track backgrounds are stored as WebP,
  which is several times smaller than the PNG at the same resolution.

### Tracks

The three racetrack backgrounds are the original artwork, used
unmodified at their original resolution. Everything else about a track
is derived from the pixels:

1. `tools/analyze_tracks.py` classifies every pixel into asphalt, kerb,
   grass, sand or scenery.
2. `tools/find_start_line.py` finds the checkered start/finish band.
3. `tools/walk_racing_line.py` thins the drivable area to a
   one-pixel-wide centre line, removes the paddock access road and the
   short spurs that stick out of the centre line, and traces the
   circuit.
4. `tools/generate_tracks.py` writes the per-track configuration: the
   checkpoints, the surface grid, the barriers, the start grid, the
   dynamic object positions and the tow truck spot.

All the coordinates in the configuration are normalised to 0..1 against
the background image, so the configuration is independent of the
display resolution.

### Driving

The handling model is a deliberately arcade one: a forward speed, a
lateral speed that the tyres scrub away, a steering rate that falls off
with speed, and a handbrake that lets the lateral speed survive so the
car slides. The player and the AI use exactly the same controller, so
an AI car is limited by exactly the same rules as a human one.

### Input

The vehicle never sees a keyboard. An input source produces a
`DriveInput`, and the three sources are merged so that whichever device
the player used last wins:

- **Keyboard.** W/S or the arrows to drive and brake, A/D or the arrows
  to steer, space to drift, R to reset, escape to pause, F2 for the
  debug view. The steering is smoothed so that a keyboard feels
  analogue.
- **Gamepad.** The left stick steers, the right trigger accelerates,
  the left trigger brakes and the A button drifts; the shoulder buttons
  work too, and the d-pad steers on pads that report the stick oddly. A
  gamepad is picked up the moment it is connected, and the interface
  switches over to the gamepad prompts.
- **Touch.** On a device with a touch screen the on-screen controls
  appear: a drag pad to steer, a gas button, a brake button and a drift
  button.

The hints at the bottom of the screen, and the control list on the "How
to Play" screen, always show the scheme the player is actually using.

---

## Known issues

- **The AI corner speed is a tuning compromise.** The tightest corners
  of the circuits have a radius of about 70 world units at the centre
  line, so the AI has to slow right down for them. It drives cleanly
  but not quickly; `AI.cornerGrip` in `src/game/config/gameplay.ts` is
  the single knob that sets how fast the field goes round. A lap of
  Beginner Circuit takes about 34 seconds.
- **The barrier is a sensor, not a wall.** The cars are kept on the
  track by a gentle nudge towards the racing line rather than by a solid
  body. A solid barrier could wedge a car against it, and a car that is
  wedged cannot drive itself out. The consequence is that a car can
  briefly ride on the kerb before it is pushed back.
- **The track edge is derived from the kerbs.** Where the artwork has no
  kerb - in the pit lane and around the grandstands - there is no
  barrier. That is deliberate: the pit lane is not part of the circuit.
- **The tow truck is drawn from rectangles** rather than a rendered
  sprite; there was no tow truck model in the downloaded assets.
- **The browser screenshot tool returns a stale frame** for the WebGL
  canvas in this environment. The game was therefore verified by reading
  the running simulation directly: positions, speeds, checkpoint
  indices, lap counts and the input values were read out of the live
  scene.

---

## Remaining tasks

Nothing that blocks the acceptance criteria. The optional work left is:

- a proper tow truck sprite, if a model can be sourced;
- music. The audio system has a music volume setting but there is no
  music track yet - the engine loop is the only continuous sound;
- a second pass over the AI tuning once more laps are completed by
  computer, so that the field can be compared against a human lap time.

---

## Technical decisions

These are the decisions that were not obvious from the brief.

**The world is 9000 units square and the design resolution is
1280x720.** The camera looks down from a height, so the zoom defaults to
0.18 and about 7100x4000 world units are visible - most of the circuit,
the view from a helicopter. The cars are drawn much larger than they
would be in a close-up view to match: a car is 176x226 units, which is
about a third of the screen height. The player can read the corners
ahead and see where the other cars are. The road on the main straight is
about 207 units wide, so a car is about 40% of it.

**The camera's scroll position is the centre of the view.** Phaser 3.60
changed this; the code was written against the older convention first
and the camera had to be corrected.

**The camera never leaves the picture of the track.** The view is kept
over the circuit, using the bounds of the racing line rather than the
bounds of the world - the artwork has wide margins of empty ground
around the track, and the camera used to wander into them. The car has
the last word over where the camera sits: the camera follows with a
lag, so that the view feels like a helicopter, but the lag is capped so
that a fast car on a tight corner is never off screen. The camera looks
slightly ahead of the car, along the car's real forward vector, so the
next corner is visible.

**The HUD is drawn on its own camera.** The main camera is zoomed out,
and that zoom is applied to everything drawn on it, so a HUD that lives
on the main camera drifts off the screen. A second camera with a zoom of
one draws the HUD, and the two cameras ignore each other's objects.

**The zoom is configurable between 0.12 and 0.45.** The lower end shows
the whole circuit at once, the upper end is a close-up of the car. The
default is the helicopter view, because that is the view that makes the
race readable. A saved zoom from before the change is migrated the first
time the save is read, so nobody is left with the old, too-close view.

**A car's heading is measured on the screen.** An angle of zero points
up the screen, so the car's forward vector is `(-sin, -cos)` and the
direction to a point has to be converted the same way. Getting this
wrong is what made the AI drive away from the circuit.

**The starting grid is worked out in world units, not in mask pixels.**
The grid is generated from the track artwork, and the spacing used to
be counted in mask pixels, which drifted out of step with the car when
the world was rescaled. The spacing is now compared against the size of
the car and the width of the road, so the cars always fit on the
tarmac with a gap between them, whatever the circuit. The cars face the
finish line: the direction of travel comes from the racing line at the
start line, and the angle is the one that makes the car's forward
vector point along it.

**The traffic light comes down when it turns green.** The race starts
the moment the light goes green, and the scene stops updating the light
from then on, so the light has to be put away at that moment rather
than waiting for the next update. The "GO!" banner goes with it and
fades away on its own. The light's place is worked out from the track
artwork, so it stands on the verge beside the start line on every
circuit.

**The controller owns the car's angle.** The Matter body is given the
angle the controller calculated, so a collision can never leave the
picture and the simulation out of step. The speed the rest of the game
sees is measured from the body rather than taken from the model, so a
car that has been stopped by something really has lost its speed.

**Surfaces are stored as a grid, not as bounding boxes.** The sand and
grass areas are scattered all over the circuit, so one box around them
would cover the whole track. The grid is 48x48 cells per track.

**The checkpoints are ordered and mandatory.** A lap only counts when
every checkpoint has been taken in order, so cutting the course cannot
shorten a lap. The positions are ranked by lap count plus the distance
to the next checkpoint, which handles a car that has crossed the line
but has not yet reached the following checkpoint.

**The game modes own their own rules.** `GameMode` is an interface with
`init`, `update`, `hud`, `isWinner` and `resultTitle`; the classic race,
the tow rush and the knockout each implement it. They share the
vehicles, the track, the physics and the renderer.

**The simulation is separate from the rendering.** The vehicle
controller owns the physics body and the driving model, the game mode
owns the rules, and the HUD only reads state. That separation is what
makes an authoritative server possible later.

**Every entity has a stable id** and the race state is plain data, so a
future multiplayer implementation can serialise it.

**Sprites are rendered by Blender rather than by the browser.** The 3D
models are converted once into transparent PNGs with a consistent
studio light rig, so the runtime cost is a normal texture load and the
look is consistent across every asset.

---

## Running it

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # the automated tests
npm run build      # the production build
```

The assets are already in the repository. To rebuild them:

```bash
npm run assets:render   # Blender: the vehicle sprites and the props
npm run assets:tracks   # the track backgrounds and the racing lines
npm run assets:audio    # the sound effects
```

Add `?touch=1` to the address to force the on-screen touch controls on,
which is useful for testing them on a desktop.
