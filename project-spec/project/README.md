# Project

**Project Metadata** describes the project and identifies its type.
**Project Content** is the tree of files that makes up the work itself.
Each Project Type defines its content format and can refine parts of the
common metadata, such as `extraSettings`.

## Project Metadata

A project can exist independently of any storage record. Its optional
`displayName` gives it a title wherever it is stored or embedded.
The [cloud storage record](../storage/README.md#cloud-storage) holds
the `owner` and `name` used to locate it in the cloud.

| Field               | Type         | Required | Meaning                                                                                                         |
| ------------------- | ------------ | -------- | --------------------------------------------------------------------------------------------------------------- |
| `type`              | Project Type | Yes      | Selects the rules for the project’s metadata and content.                                                       |
| `displayName`       | String       | No       | Title shown to users.                                                                                           |
| `description`       | String       | No       | Author’s description of the project.                                                                            |
| `instructions`      | String       | No       | Author’s instructions for using the project.                                                                    |
| `extraSettings`     | Object       | No       | Settings defined by the Project Type, such as a [Game Project’s art style](../game/extra-settings.schema.json). |
| `thumbnail`         | Image        | No       | Preview image representing the project.                                                                         |
| `aiDescription`     | Text         | No       | Description of the project’s content for use by AI.                                                             |
| `aiDescriptionHash` | String       | No       | Hash of the content used to produce the AI description.                                                         |

For `displayName`, `description`, `instructions`, `aiDescription` and
`aiDescriptionHash`, an omitted value and the empty string (`""`) have
the same meaning. Each can be omitted independently. Saving a project
does not require writing out missing values.

A nonempty hash identifies the version of the content described by
`aiDescription`. Updating the hash alone would incorrectly mark an older
description as current. See [Storage](../storage/README.md) for how each
format represents these fields.

## Project Content

The Project Type defines the layout and meaning of the files under the
project root. For example, a [Game Project](../game/README.md#content)
uses `assets/index.json` for its stage, while a
[Guided Lesson Project](../guided-lesson/README.md#content) uses
`index.json` for its lesson configuration.

### Project paths

Project paths follow POSIX conventions. They are case-sensitive and relative
to the specified root. Only `/` separates components. Platform-specific
restrictions on extracting or running a project do not affect its validity.

A file or directory name must be nonempty, must differ from `.` and `..`, and
cannot contain `/` or NUL. Names such as `CON`, `a\b` and `音效?` are valid.
Treat directory names literally. For example, `story%25` and `story%` identify
different resources.

Resolve resource paths against the owning config directory unless the type
specifies another base. Never resolve outside the content root. Reject file
collisions, including collisions with reserved storage names.

### File contents

Encode text as UTF-8. Each key in a JSON object must be unique. Treat media
files as opaque bytes.

## Embedded projects

A project can include another project as part of its content. The embedded
project has its own metadata, content and root. It inherits no metadata
from its parent.

For example, a [Playground Lesson Project](../playground-lesson/README.md#embedded-game-project)
can embed a Game Project under `exercise/`. The game’s stage is at
`assets/index.json` relative to the game and `exercise/assets/index.json`
relative to the lesson. See [Storage](../storage/README.md#embedded-projects)
for the corresponding metadata paths.
