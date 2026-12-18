# Storage mappings

## Cloud storage

A **Cloud Project Record** stores a [Project](../project/README.md) together
with its cloud identity and storage state. The pair `owner` and `name`
identifies the record as `owner/name`. The record also has an `id`,
`revision`, `visibility`, `createdAt` and `updatedAt`. These fields belong
to the record and stay in the cloud when the project is exported.

For example, Alice can export `alice/my-game` with the title `Moon Garden`.
Bob can save the same project as `bob/garden` and keep `Moon Garden` as its
`displayName`. The two records have independent identities and revisions.

The [OpenAPI contract](../../docs/openapi.yaml) represents the record as
`Project`. Its `type`, `displayName`, `description`, `instructions` and
`extraSettings` fields carry [Project Metadata](../project/README.md#project-metadata).

`Project.files` maps each content path to a universal URL for the file’s
bytes. It also includes the optional AI description and hash files.
`Project.thumbnail` holds the top-level thumbnail URL.

An [embedded project](../project/README.md#embedded-projects) shares the
parent’s cloud record. It has its own `displayName` if supplied. Its files,
including its own metadata and optional
thumbnail, appear under its root in the parent’s `Project.files` map.

## Portable layout

XBP archives and portable directories use the same paths for
[Project Metadata](../project/README.md#project-metadata) and
[Project Content](../project/README.md#project-content). The metadata paths
below are reserved. Type-specific content must use distinct paths.

| Logical data                                                             | XBP entry or portable directory path                                  |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Project type, display name, description, instructions and extra settings | [`builder-meta.json`](builder-meta.schema.json)                       |
| Optional thumbnail                                                       | `builder-thumbnail.<extension>`                                       |
| Optional AI description                                                  | `builder-ai-description.md`                                           |
| Optional hash of the content described by the AI                         | `builder-ai-description.hash`                                         |
| Type-specific content                                                    | Paths relative to the project root, as defined by the content format. |

For each of `builder-ai-description.md` and `builder-ai-description.hash`,
a missing file and a zero-byte file have the same meaning.

Each project root may contain at most one thumbnail. Its filename extension
should match the image format.

For example, in a [Game](../game/README.md) project, `main.spx` and
`builder-meta.json` share the same directory. The stage configuration
keeps its path `assets/index.json` in both the XBP archive and the local
project directory.

```text
.
├── builder-meta.json
├── builder-thumbnail.png
├── main.spx
├── Hero.spx
└── assets/
    ├── index.json
    └── sprites/
        └── Hero/
            └── index.json
```

### [builder-meta.json](builder-meta.schema.json)

Each project root must contain `builder-meta.json` with an explicit `type`.
An empty `displayName`, `description` or `instructions` may be omitted or
stored as `""`. Omit cloud record fields such as `owner` and `name`.

[Example: builder-meta.json](../examples/storage/builder-meta.json)

### Embedded projects

Apply the same mapping at the embedded project’s root. For example,
`builder-meta.json` describes the lesson and `exercise/builder-meta.json`
describes the game when [the configured root](../playground-lesson/README.md#embedded-game-project)
is `exercise`. Each root can have its own thumbnail, AI description and hash.

## XBP

An XBP file is a ZIP archive containing the [portable layout](#portable-layout)
at its root, with no enclosing directory.

## Local directory

A local project directory follows the [portable layout](#portable-layout),
with the directory itself serving as the project root.
