# Playground course content

Read the required [`index.json`](index.schema.json) and `main_course.gox` at
the course root. The latter is the lesson program. Preserve its source text.
`inEditorPath` selects the initial view inside the learner editor and
`copilotContext` supplies course instructions.

The inner `project.type` selects the learner editor. Its current value
`spx` selects [Game content](../game/README.md). The outer project type
remains `playground-course`. Load and write that entire content tree relative
to `project.root`. The path must be a nonempty directory path without a
trailing slash or overlap with course resources. Keep it unchanged on export.
Never add a second storage envelope. In the [example](../../docs/develop/tutorial-v2/example-tutorial-course),
`project/assets/index.json` is the game stage. The root `index.json` configures
the lesson.

## Media

| Config path                                            | Output file in the same directory |
| ------------------------------------------------------ | --------------------------------- |
| [`assets/images/<name>/index.json`](image.schema.json) | `image` plus source extension     |
| [`assets/videos/<name>/index.json`](video.schema.json) | `video` plus source extension     |

Discover immediate resource directories with a config. Each name is a
single literal path segment of 1–100 Unicode code points, unique within its
kind. Resolve `path` relative to the config and require the referenced file.
Keep the media bytes and `builder_id` when renaming or normalizing the file.
Accept missing IDs on input. The GUI can read nested paths and normalizes
them to the names above on full export.

Video dimensions are a pair. Treat both as unknown if either is missing,
non-numeric, fractional or nonpositive. A reader may recover dimensions
from the media. Omit both when unknown, even on a successful save.
