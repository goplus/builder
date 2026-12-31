# Playground Lesson Project

A Playground lesson combines a lesson program, media and an embedded Game Project
for the learner.

## Metadata

The [Project Metadata](../project/README.md#project-metadata) declares `type`
as `playground-lesson`. This type defines no additional metadata fields.

## Content

Both files below are required at the lesson root.

| Path                                 | Meaning                         |
| ------------------------------------ | ------------------------------- |
| [`index.json`](index.schema.json)    | Playground lesson configuration |
| [`main_lesson.gox`](#main_lessongox) | Lesson source code              |

### [index.json](index.schema.json)

The lesson configuration locates the learner’s project and sets its starting view.
`inEditorPath` selects the initial view inside the learner editor and
`copilotContext` supplies lesson instructions.

The required `project.type` value `spx` selects the learner editor.
`project.root` locates the [embedded Game Project](#embedded-game-project)
relative to the lesson root. This directory path must be nonempty, have
no trailing slash and avoid overlap with lesson resources.

[Example: index.json](../tests/roundtrip.json#/playground/config)

### Embedded Game Project

The directory at `project.root` contains a [Game Project](../game/README.md)
using the [portable directory layout](../storage/README.md#embedded-projects).
Its `builder-meta.json` declares `type` as `game`. Its display name, thumbnail
and settings such as `extraSettings.artStyle` belong to the game alone.
The lesson retains its own metadata and type `playground-lesson`.

For example, with `project.root` set to `exercise`, the two projects share
one directory tree.

```text
.
├── builder-meta.json
├── index.json
├── main_lesson.gox
└── exercise/
    ├── builder-meta.json
    ├── main.spx
    └── assets/
        └── index.json
```

[Example: exercise/builder-meta.json](../tests/roundtrip.json#/playground/embeddedMetadata)

### main_lesson.gox

This file contains the lesson program. It can reference the lesson’s
[media resources](#media) by name.

[Example: main_lesson.gox](../tests/roundtrip.json#/playground/code)

### Media

Each image or video has a **name** that identifies it throughout the lesson.
Lesson code uses this name to reference the resource. Names are unique
within each kind, so an image and a video can share a name.

The resource directory supplies `<name>` as a single nonempty literal path
segment. The name is not repeated in `index.json`.

| Path                                                   | Meaning             |
| ------------------------------------------------------ | ------------------- |
| [`assets/images/<name>/index.json`](image.schema.json) | Image configuration |
| [`assets/videos/<name>/index.json`](video.schema.json) | Video configuration |

For example, `playVideo "intro"` refers to the video named `intro` in
`assets/videos/intro/`. Its `index.json` gives the file’s relative `path`.
If `path` is `clips/start.mp4`, the file must exist at
`assets/videos/intro/clips/start.mp4`. Changing the file and its `path`
leaves the code reference intact. Renaming the resource to `welcome`
changes the directory name and the corresponding reference becomes
`playVideo "welcome"`.

The optional `builder_id` identifies a resource to the editor. Lesson code
never uses it to look up media. When present, it must be unique within its
media collection and remain stable across saves and renames.

### [Image](image.schema.json)

`assets/images/<name>/index.json` identifies the image file for this resource.

### [Video](video.schema.json)

`assets/videos/<name>/index.json` identifies the video file and records its
dimensions when known. The optional `width` and `height` fields must appear
together. Both are positive integers measured in pixels.

[Example: assets/videos/intro/index.json](../tests/roundtrip.json#/playground/video)
