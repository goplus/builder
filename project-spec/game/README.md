# Game Project

A Game Project combines project metadata with a playable game based on
[SPX](../spx/README.md). The same rules apply to standalone and embedded games.

## Metadata

The [Project Metadata](../project/README.md#project-metadata) declares `type`
as `game`.

### [Extra settings](extra-settings.schema.json)

The optional `extraSettings` object in the game’s metadata
describes its art style, camera perspective and whether these settings
were generated automatically or chosen manually. An embedded game can
have its own `artStyle` independently of the lesson.

## Content

A Game Project follows the [SPX layout](../spx/README.md) relative to the
game root. The schemas below extend SPX with optional resource metadata,
editor ordering and restrictions on the supported formats.
The [sample game](../../docs/develop/tutorial-v2/example-tutorial-course/project)
contains two sprites.

### Resource metadata

Sprites, sounds, backdrops, costumes, animations, Font Families and monitors can have a
`builder_id`. This opaque string identifies the resource to the editor
across saves and renames. IDs must be unique within each collection.
For example, costume IDs must be unique within a sprite.

SPX references use resource names independently of these IDs. For example,
a sprite named `Hero` with `builder_id` set to `"spr-17"` appears as
`"Hero"` in `zorder` and `camera.on`. The editor’s `builder_spriteOrder`
array refers to the same sprite as `"spr-17"`.

Sprites, sounds and backdrops can also carry `builder_assetMetadata`,
an object containing information about the corresponding asset in the
asset library. Its internal structure is outside this specification.

### [Stage](index.schema.json)

**Resource order.** The optional `builder_spriteOrder` and `builder_soundOrder`
arrays list resource IDs in editor order. Each entry refers to an existing
`builder_id` in the corresponding collection and may appear only once.
Only listed resources have a specified editor order. The order of sprites
in the editor is independent of the [drawing order](../spx/index.schema.json)
in `zorder`.

[Example: assets/index.json](../tests/roundtrip.json#/game/exampleStage)

### [Sprite](sprite.schema.json)

Game Projects support [SPX frame animations](../spx/README.md#animation)
in `fAnimations`.

[Example: assets/sprites/Hero/index.json](../tests/roundtrip.json#/game/expectedSprite)

[Example: fAnimations.jump](../tests/roundtrip.json#/game/animation/expected)

### [Sound](sound.schema.json)

The [SPX sound configuration](../spx/sound.schema.json) can include
`builder_id` and `builder_assetMetadata` as described in
[Resource metadata](#resource-metadata).

### [Font Family](font.schema.json)

The optional `builder_id` identifies the Font Family within the project’s
Font Collection. It belongs to the family alongside `faces`.
`fontPreferences` refers to the family by name.

An XBuilder Preset Font used by the project belongs to its
[SPX Font Collection](../spx/font.schema.json). Its font file is part of
the project’s content.

### [Monitor](monitor.schema.json)

An [SPX Monitor](../spx/monitor.schema.json) can include an optional
`builder_id` as described in [Resource metadata](#resource-metadata).
