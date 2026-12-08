# RACE OR DIE

**Race hard. Crash harder.**

A miniature arcade racing game for the browser, built with Phaser 3,
Matter.js, TypeScript and Vite.

Three racetracks, eight car colours, three game modes and up to eight
racers.

![The main menu](tools/menu.jpg)

![A race on the Beginner Circuit](tools/race.jpg)

---

## Running it

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # the automated tests
npm run build      # the production build into dist/
```

The assets are already in the repository, so there is nothing else to
download to play it.

---

## Controls

The view is from a helicopter: high enough to see a good part of the
circuit at once, so that the corners ahead and the other cars are
readable. The zoom can be changed in the settings.

The game works with a keyboard, with a gamepad, and with the on-screen
controls on a touch device. Whichever device you use last is the one the
on-screen hints describe, so a player with a gamepad plugged in is never
told to press a key.

### Keyboard

| Key | Action |
| --- | --- |
| `W` / `Up` | Accelerate |
| `S` / `Down` | Brake, and reverse when stopped |
| `A` / `Left` | Steer left |
| `D` / `Right` | Steer right |
| `Space` | Handbrake - hold it to drift through a corner |
| `R` | Reset your car |
| `Esc` | Pause the race |
| `F2` | Toggle the track debug view |

The arrow keys and the space bar never scroll the page.

### Gamepad

| Control | Action |
| --- | --- |
| Left stick | Steer |
| Right trigger | Accelerate |
| Left trigger | Brake and reverse |
| `A` | Handbrake - drift |
| `RB` / `B` | Accelerate or brake, on a pad without triggers |
| `Start` | Pause the race |

A gamepad is picked up the moment it is connected, and the interface
switches over to the gamepad prompts.

### Touch

On a device with a touch screen the on-screen controls appear: a drag pad
to steer, a gas button, a brake button and a drift button. Add `?touch=1`
to the address to force them on, which is useful for testing them on a
desktop.

---

## The game modes

- **Classic Race.** Between one and five laps around the circuit. The
  checkpoints have to be taken in order, so cutting the course does not
  shorten a lap.
- **Tow Rush.** Everyone starts together and races for the flatbed tow
  truck. The first car properly on the loading platform wins.
- **Knockout.** Every twenty seconds the car in last place is
  eliminated, until only one car is left.

## The tracks

| Track | Difficulty | Shape |
| --- | --- | --- |
| Beginner Circuit | Beginner | A wide, flowing S-course |
| Circular Speedway | Intermediate | A big loop with a complicated infield |
| Grand Circuit | Advanced | The longest circuit, with the most corners |

---

## How it is put together

```text
src/
├── game/
│   ├── ai/           the AI driver
│   ├── config/       all the tuning values
│   ├── controllers/  the keyboard, the gamepad and the touch controls
│   ├── entities/     the tow truck and the dynamic objects
│   ├── modes/        the three game modes and the shared race rules
│   ├── physics/      the typed Matter.js wrapper
│   ├── scenes/       the menu, the setup screen, the race, the results
│   ├── systems/      audio, effects, the HUD, storage, the surfaces
│   ├── tracks/       loading a track's configuration
│   └── vehicles/     the arcade handling model
├── ui/               the shared widgets
├── types/            the shared types
└── main.ts
```

The important separation is between the **simulation** and the
**rendering**. The vehicle controller owns the physics and the driving
model, the game mode owns the rules, and the HUD only reads state. The
vehicle never talks to a keyboard: an input source produces a
`DriveInput`, and the player, the AI and the touch controls all produce
the same thing. That is what makes an authoritative server possible
later.

Every entity has a stable id and the race state is plain data, so it can
be serialised.

---

## The assets

Nothing in the game is third-party music or art from a commercial game.

- **The vehicle.** The Kenney `sedan-sports` car, rendered from its GLB
  model into eight colour variants by `tools/render_sprites.py`. It was
  picked from the kit with `tools/compare_cars.py`, which renders the
  models side by side: the sedan sports has the clean bodywork, the
  windscreen and the rear window that read well from directly above.
  The
  recolouring happens at the texture atlas level: the painted bodywork
  swatches are replaced in a clone of the atlas, so the tyres stay black,
  the glass stays clear and the headlights keep their own colour. A
  global tint is never applied.
- **The props.** The concrete barrier, traffic cone, tyre stack and the
  two kinds of tree, rendered with the same camera and the same studio
  light rig, so all the sprites share one look.
- **The shadows.** EEVEE's shadow catcher is unreliable across Blender
  versions, so the shadow is generated from the sprite's own alpha
  channel: the silhouette is squashed, blurred, offset and tinted.
- **The tracks.** The three racetrack backgrounds are used as they were
  drawn, at their original resolution.
- **The sounds.** Every sound is synthesised from scratch by
  `tools/generate_audio.py`.

### Rebuilding the assets

```bash
npm run assets:render   # Blender: the vehicle sprites and the props
npm run assets:tracks   # the track backgrounds and the racing lines
npm run assets:audio    # the sound effects
```

`tools/analyze_tracks.py` classifies every pixel of a track into asphalt,
kerb, grass, sand or scenery. `tools/walk_racing_line.py` thins the
drivable area to a centre line and traces the circuit. The results are
written to `public/assets/tracks/<id>/` as normalised coordinates, so
the configuration is independent of the display resolution.

---

## The tests

```bash
npm test
```

The tests cover the parts that are worth testing: the lap counting and
the checkpoint validation, the race positions, the countdown, the three
game modes and their victory conditions, the elimination schedule, the
tow truck, the input sources, and the AI driver - which is asked to
complete a lap of each of the three circuits.

---

## Notes

- The debug view (`F2`) draws the collision polygons, the surface zones,
  the checkpoints, the racing line, the start grid and the dynamic
  objects.
- `tools/track-editor.html` is a small editor for the racing line: click
  on a track to place the waypoints and export the JSON.
- The game is designed for a 1280x720 canvas and scales to fit the
  window.
