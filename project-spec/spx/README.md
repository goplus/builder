# SPX game files

This module describes a portable subset of the [SPX v4.0.4 project
format](https://github.com/goplus/spx/blob/v4.0.4/internal/core/project/config.go).
It covers the formats used by XBuilder. Other SPX features are outside
this subset. The schemas are open to extensions.

All paths below are relative to the game directory. Use POSIX paths,
UTF-8 source and JSON. Read each resource path relative to its config file.
The game directory can be relocated as a unit.

Resource names are case-sensitive. Different kinds of resources may share
a name. A single POSIX path component is nonempty, differs from `.` and
`..`, and contains neither `/` nor NUL. A backslash is literal.
Platform-specific filename restrictions are outside this format.

| File                                                       | Meaning                   |
| ---------------------------------------------------------- | ------------------------- |
| `main.spx`                                                 | Stage source              |
| `<sprite>.spx`                                             | Sprite source             |
| [`assets/index.json`](index.schema.json)                   | Stage configuration       |
| [`assets/sprites/<sprite>/index.json`](sprite.schema.json) | Sprite configuration      |
| [`assets/sounds/<sound>/index.json`](sound.schema.json)    | Sound configuration       |
| [`assets/fonts/<family>/index.json`](font.schema.json)     | Font Family configuration |

## [Stage](index.schema.json)

`assets/index.json` configures the stage. Its `backdrops` array lists the
[backdrops](backdrop.schema.json) available to the stage.

The viewport (`run`) shows part or all of the map. World positions measure
offsets from the map center in logical units, positive right and up.
For each of `run` and `map`, specify both `width` and `height` or omit both.
The optional `map.mode` controls the background layout. SPX uses
`MapModeFill` when it is absent.

`camera.on` names the followed sprite. An absent or empty value means the
camera follows no sprite. The `zorder` array lists sprites
and [widgets](#widgets) in drawing order. A string names a sprite. An
object contains a widget’s configuration.
The stage’s `fontPreferences` sets the project-wide Font Preferences,
listing [Font Families](font.schema.json) in fallback order.

## [Sprite](sprite.schema.json)

The directory name identifies the sprite and must be unique among sprites
in the game. It serves as an XGo identifier for the sprite type and the
field that holds the sprite instance. It must start with a Unicode
letter or `_`. Subsequent characters can also be Unicode decimal digits.
For example, `Hero_2` and `角色2` are valid, while `2Hero` and `Hero-2` are
not.

To avoid conflicts in XGo code, SPX reserves the following sprite names.
These include language keywords and names such as `main`, `println` and `int`.

```text
func main println if else for range break continue return switch case default
type struct map chan nil true false iota const import package var error
interface fallthrough go defer select int float64 string bool void
```

`assets/sprites/Hero/index.json` configures the sprite named `Hero`,
`Hero.spx` contains its code, and `"on": "Hero"` in `camera` selects it
as the camera target. The sprite’s `costumes` array lists its
[costumes](costume.schema.json), including animation frames.

The sprite’s `collisionShapeType` determines the order of values in
`collisionShapeParams`. A rectangle uses width and height, a circle uses
radius, a capsule uses radius and height, and a polygon uses successive
x/y pairs for its vertices. Each coordinate of `collisionPivot` is optional
and defaults independently to zero.

## Animation

Each key in a sprite’s `fAnimations` object is an animation name. These
names are strings and must be unique within the sprite. For example,
`animate "jump"` selects the sprite’s `jump` animation. The default animation
and state bindings use the same keys.

An animation plays a contiguous range of [costumes](costume.schema.json)
in the order they appear in the sprite’s `costumes` array. `frameFrom` and
`frameTo` refer to the first and last costumes by name, including both
endpoints. If both refer to the same costume, the animation has one frame.
The optional `frameFps` sets the playback rate in frames per second.
SPX uses 25 frames per second when the field is absent or zero.
Sound actions refer to sounds by name.

## [Backdrop](backdrop.schema.json)

A backdrop defines a background for the stage. Its `name` must be a string unique
within the stage’s `backdrops` array. A name such as `Level 1/Day` is valid
because the name is independent of the image path.

For example, `setBackdrop "Sky"`
selects the backdrop named `Sky`. The stage’s `backdropIndex` selects a
backdrop by its zero-based position in the array.

The image file must exist at `path` relative to `assets/`. For example,
`"path": "clouds.png"` refers to `assets/clouds.png`. Divide `x` and `y` by
`bitmapResolution` to obtain the pivot in logical units from the top left.

[Example: backdrops[0]](../examples/spx/backdrop.json)

## [Costume](costume.schema.json)

A costume defines an appearance of a sprite. Its `name` must be a string unique
within that sprite’s `costumes` array, including [animation](#animation)
frames. Two sprites can each have a costume named `idle`.

For example, `setCostume "idle"`
selects the current sprite’s costume named `idle`. The sprite’s
`costumeIndex` selects a costume by its zero-based position in the array.

The image file must exist at `path` relative to the sprite directory.
For example, `"path": "pose.png"` on `Hero` refers to
`assets/sprites/Hero/pose.png`. Divide `x` and `y` by `bitmapResolution`
to obtain the pivot in logical units from the top left. The `faceRight`
field describes the costume’s orientation.

[Example: costumes[0]](../examples/spx/costume.json)

## Widgets

A widget is a user interface element on the stage. Its configuration lives
directly in `assets/index.json` as an entry in `zorder`. The `type` field
selects the widget kind. The `name` string must be unique among all
widgets on the stage. This subset covers only the [Monitor](monitor.schema.json).

## [Monitor](monitor.schema.json)

A monitor displays a property of the stage or a sprite. Its `name` identifies
the widget in code. For example, `getWidget(Monitor, "Score")` looks up the
monitor named `Score`. Its `label` is the displayed text. The `target` field
names a sprite or selects the stage with an empty string. The `val` field
names the property on that target.

Modes 1 and 2 show a normal or large readout. In slider mode (3),
`sliderMin` and `sliderMax` set the range and `isDiscrete` selects integer
steps. In list mode (4), `width` and `height` set the list dimensions.
An omitted `fontPreferences` inherits the project’s Font Preferences.
An explicit array, even an empty one, replaces them for this monitor.

[Example: zorder[0]](../examples/spx/monitor.json)

## [Sound](sound.schema.json)

The sound’s directory name must be unique among sounds in the game.
It must be a single POSIX path component, so it cannot contain `/`.
For example, `assets/sounds/a\b/index.json` names the sound `a\b`.

`play "boing"` and
an animation’s `"onStart": { "play": "boing" }` both refer to the sound in
`assets/sounds/boing/`. Its `index.json` uses `path` to locate the audio file,
which can have a different name such as `spring.wav`. The audio file must
exist at that path.

## [Font Family](font.schema.json)

A project’s Font Collection consists of the Font Families stored under
`assets/fonts/`. Each directory name must be a single POSIX path component
unique within the Font Collection. It names the Font Family and cannot be
`default`.

Each Font Family contains exactly one Font Face. The single entry in
`faces` specifies the font file’s `path` relative to the family directory.

For example, in `"fontPreferences": ["Storybook", "default"]`, the first
name refers to the Font Family defined in `assets/fonts/Storybook/index.json`.
The reserved name `default` refers to the spx Default Font. The runtime
provides this family, so it has no entry in the project’s Font Collection.

## Tilemaps

Resolve `tilemapPath` relative to `assets/`. A path with the extension `.json`
selects a legacy document with optional decorators and resources under
`assets/tilemaps/`. Otherwise the path names a directory containing
`tilemap.json`, optional `decorator.json` and local resources. The game can also
reference other maps at runtime. Tile data is opaque to this subset.
