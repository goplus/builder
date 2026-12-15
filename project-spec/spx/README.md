# SPX game files

This module describes a portable subset of the [SPX v4.0.4 project
format](https://github.com/goplus/spx/blob/v4.0.4/internal/core/project/config.go).
It covers the stage, sprite and media records used here. Other engine
features can have additional representations. The schemas are open to
extensions. Consumers can add constraints without changing this module.

All paths below are relative to the game directory. Use slash separators,
UTF-8 source and JSON. Read each resource path relative to its config file.
The game directory can be relocated as a unit.

| File                                                       | Meaning                                     |
| ---------------------------------------------------------- | ------------------------------------------- |
| `main.spx`                                                 | Stage source                                |
| `<sprite>.spx`                                             | Source for the sprite with this name        |
| [`assets/index.json`](index.schema.json)                   | Stage, map, viewport, camera and draw order |
| [`assets/sprites/<sprite>/index.json`](sprite.schema.json) | Transform, physics, costumes and animations |
| [`assets/sounds/<sound>/index.json`](sound.schema.json)    | Audio path, sample rate and sample count    |
| [`assets/fonts/<family>/index.json`](font.schema.json)     | Font face paths                             |

## Stage and resources

The viewport (`run`) shows part or all of the map. World positions measure
offsets from the map center in logical units, positive right and up.
`camera.on` names the followed sprite or is empty. In `zorder`, strings name
sprites and objects describe widgets. Keep their drawing order. A font
preference list gives fallback order, with `default` selecting the built-in
family.

Backdrops and costumes use [image records](image.schema.json). Select by
zero-based index in the respective array. A backdrop path starts at
`assets/`, a costume path at its sprite directory. Divide image-space
pivot coordinates by the bitmap resolution to get logical coordinates
from the top left. A costume's `faceRight` describes its orientation.
Keep the original image bytes alongside the record.

Frame animations are keyed by name. Each names an inclusive interval in the
sprite's costume list. `frameFps` is frames per second. Sound actions refer
to a sound directory by name. The default animation and state bindings
refer to animation keys in the same sprite.

## Tilemaps

Resolve `tilemapPath` relative to `assets/`. A path containing `.json`
selects a legacy document with optional decorators and resources under
`assets/tilemaps/`. Otherwise the path names a directory containing
`tilemap.json`, optional `decorator.json` and local resources. Preserve
the tree, including other maps used by runtime calls. Tile data is opaque
to this subset. See the [versioned map reader](https://github.com/goplus/spx/blob/v4.0.4/internal/tilemap/load.go).
