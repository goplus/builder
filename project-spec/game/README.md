# Game content

Use the [SPX layout](../spx/README.md) relative to the game root, including
when the game is embedded. Apply the following entry schemas to full writes.
They include the SPX rules. The [sample game](../../docs/develop/tutorial-v2/example-tutorial-course/project)
illustrates a compatible input with two sprites.

| Document                   | Writer schema                  |
| -------------------------- | ------------------------------ |
| Stage                      | [index](index.schema.json)     |
| Sprite                     | [sprite](sprite.schema.json)   |
| Sound                      | [sound](sound.schema.json)     |
| Font family                | [font](font.schema.json)       |
| Widget in stage draw order | [monitor](monitor.schema.json) |

## Discovery and references

1. Read `assets/index.json`, treating a missing file as an empty input.
   Read the first available stage source in order of `main.spx`, `index.spx`,
   `main.gmx`, `index.gmx`. Missing stage or sprite source means empty text.
   Write `main.spx` and a root-level `<name>.spx` for each sprite.
2. Discover immediate sound and sprite directories with an `index.json`
   and each font directory. Load sounds before resolving animation sounds.
   Require the referenced media and the single face of each font. Preserve
   optional `builder_assetMetadata` as opaque asset-library data.
3. Assign missing editor IDs as described by the [common rules](../project/README.md).
   Use `builder_spriteOrder` and `builder_soundOrder` for editor lists. A
   full write lists every corresponding ID exactly once. On read, retain
   discovery order for unlisted objects and place them before listed ones.
4. Resolve `zorder` strings and camera targets by sprite name. Missing
   draw order means an empty list. Skip unresolved names on compatibility
   reads and clear unresolved camera targets. Write current sprite names
   in drawing order followed by widgets in their own order. Reordering the
   editor list alone must never change drawing order.

For new names use 1–100 Unicode code points, unique among siblings of the
same kind. Sound and font names must be path segments. Reserve `default`
for the built-in font. Sprite names start with a Unicode letter or underscore
and continue with those characters or decimal digits. Exclude these names:

```text
func main println if else for range break continue return switch case default
type struct map chan nil true false iota const import package var error
interface fallthrough go defer select int float64 string bool void
```

Renaming a sprite moves its directory and script. Retain its ID and rewrite
drawing and camera references. Deleting it removes its drawing entries and
clears a camera following it. Append a newly created sprite to both orders.
A sound rename must update animation actions. Removing the sound clears
those actions. Keep code references separate from these structured changes.

## Stage normalization

- Read `backdrops`, falling back to `scenes` then `costumes`. For the
  selected index use `backdropIndex`, `sceneIndex`, then `currentCostumeIndex`,
  defaulting to zero. Use zero for an empty collection. Write current keys.
- The viewport is fixed at 480 × 360 even when incoming `run` differs.
  Missing map dimensions default to that size. Keep `repeat` or
  `actualSize`, otherwise use `fillRatio`. Default layer sort is the empty
  string. Default max FPS is 60. Set audio attenuation to 1 when the map
  exceeds the viewport in either dimension, otherwise 0. Maximum audio
  distance is 768.
- Physics defaults off. Write automatic collision layer selection as the
  inverse of physics enabled. Retain supplied gravity, friction and drag.
- With no font preferences, use `["default"]` if fonts exist. If both fonts
  and preferences are missing, materialize the [legacy fallback](../../gui/src/assets/fonts/basic-chinese/basic-chinese.ttf)
  as `basic-chinese` followed by `default`. New games can specify
  `["default"]` explicitly.
- Only monitor widgets are supported. An empty target means stage, otherwise
  the target names a sprite. `val` names its property. Modes 1–4 mean normal,
  large, slider and list. Emit slider settings only for mode 3 and dimensions
  only for mode 4. Unsupported styles fall back to `default`.
- Preserve tilemaps as described in the SPX layout. Keep unmodeled stage,
  sprite and sound extension data when rewriting those records.

## Sprite and media normalization

Use the [minimal sprite fixture](../tests/roundtrip.json) for defaults. The
only edit in that case is the x coordinate. Read `currentCostumeIndex` when
`costumeIndex` is absent. Use zero for an empty list. Collision parameters
are empty for none or auto, width and height for a rectangle, radius for a
circle, radius and height for a capsule and successive x/y pairs for a polygon.

- Bitmap resolution defaults to 1. Missing costume pivot components default
  to zero. Apply a legacy sprite pivot by adding its x and subtracting its y
  from each logical costume pivot. Center a backdrop with missing pivot data
  or the legacy combination of zero coordinates and numeric `faceRight`.
  Multiply logical pivots by resolution on write. Retain known image dimensions.
- Write backdrop and costume filenames as `backdrop-<name>` and
  `costume-<name>` plus the original extension. Escape literal percent,
  slash and NUL in those filenames as `%25`, `%2F`, `%00` respectively.
  Use `sound` and `font` plus source extension in their own directories.
  Missing audio rate and sample count default to zero.
- Resolve animation endpoints by costume name or legacy zero-based index.
  Accept `from`, `to` and `fps` when their frame-prefixed fields are absent.
  Require an ordered, nonempty range. Default rate is 10. Duration in seconds
  is frame count divided by rate. Write the ceiling of frame count divided by
  edited duration. Use `onPlay.play` for looping audio and `onStart.play` for
  one-shot audio. Prefer the former on input. Drop unresolved sound actions.
- Extract animation frames from the ordinary costume list, stripping an
  existing `__animation_<animation>_` prefix for editing. Export ordinary
  costumes first, then each animation's contiguous frames with this prefix
  restored. Write their first and last names as endpoints. Preserve frame
  IDs. Resolve `defaultAnimation` and the die, step, turn and glide bindings
  by name. Omit unresolved bindings. Costume sets and motion or transform
  animations are outside the supported editing subset.
