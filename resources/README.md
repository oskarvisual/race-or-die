# Source assets

The rendered sprites in `public/assets/` are committed, so the game can
be built and played without anything else. This folder holds the
original source files that the rendering pipeline works from.

## Where the models come from

All of them are freely licensed:

| Model | Author | Licence |
| --- | --- | --- |
| Car Kit (`race.glb` and the rest of the kit) | Kenney | CC0 |
| Concrete Barrier | J-Toastie | CC0 |
| Trees | Quaternius | CC0 |
| Pine Trees | Quaternius | CC0 |
| Traffic Cone | Quaternius | CC0 |
| Tires | Quaternius | CC0 |

The three racetrack backgrounds are the original artwork and are used
unmodified.

## Rebuilding the sprites

The source models are expected in `resources/source-models/`, with the
same layout as the downloads:

```text
resources/source-models/
├── Models/GLB format/          the Kenney car kit
├── Textures/colormap.png
├── ConcreteBarrier.obj
├── ConcreteBarrier.mtl
├── Normal Trees.fbx
├── Resource_PineTree_Group.fbx
├── Debris_Tires.fbx
└── TrafficCone.fbx
```

With the models in place:

```bash
npm run assets:render   # the vehicle sprites and the props
npm run assets:tracks   # the track backgrounds and the racing lines
npm run assets:audio    # the sound effects
```

The rendering needs Blender 5 (`brew install --cask blender`) and the
Python packages `numpy` and `Pillow`.
