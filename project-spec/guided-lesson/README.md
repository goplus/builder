# Guided Lesson Project

A guided lesson specifies where the learner starts in XBuilder and how
Copilot should guide them.

## Metadata

The [Project Metadata](../project/README.md#project-metadata) declares `type`
as `guided-lesson`. This type defines no additional metadata fields.

## Content

Both files below are required at the content root.

| Path                              | Meaning                         |
| --------------------------------- | ------------------------------- |
| [`index.json`](index.schema.json) | Guided lesson configuration     |
| [`prompt.md`](#promptmd)          | Author instructions for Copilot |

### [index.json](index.schema.json)

The lesson configuration specifies the learner’s starting page. The
`entrypoint` field holds the XBuilder route to that page. If the route
opens another project, that project remains separate from the lesson.

[Example: index.json](../tests/roundtrip.json#/guided/config)

### prompt.md

This file contains the author’s instructions for Copilot. The prompt
includes all Markdown formatting, line breaks and any trailing newline.

[Example: prompt.md](../tests/roundtrip.json#/guided/prompt)
