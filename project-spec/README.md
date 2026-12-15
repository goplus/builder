# XBuilder Project specification

A project has one type, metadata and a tree of content files. A content tree
can also appear inside another project. To implement a reader, open the
[storage representation](storage/README.md), select the type, then resolve
all content paths relative to that type's root.

| Project type                                     | Content                                        | First file to read  |
| ------------------------------------------------ | ---------------------------------------------- | ------------------- |
| [game](game/README.md)                           | [SPX](spx/README.md) with Builder editing data | `assets/index.json` |
| [guided-course](guided-course/README.md)         | Starting page and author prompt                | `index.json`        |
| [playground-course](playground-course/README.md) | Lesson, media and a learner game               | `index.json`        |

Read the [common contract](project/README.md) for identity, references and edit
semantics. Each type owns its layout, compatibility rules and schemas. Add a
type by documenting its content root, registering its discriminator in
[portable metadata](project/metadata.schema.json) and adding test cases.
A content specification can depend on another without importing its storage
rules. The SPX subset targets [v4.0.4](https://github.com/goplus/spx/tree/v4.0.4).

## Reading and writing

- Markdown defines relationships, compatibility reads and observable edits.
  Draft 2020-12 schemas constrain JSON **after a current full export**.
  Optional fields may be absent. A JSON null requires explicit permission.
  Objects allow extensions unless closed by a schema.
- Read old input using the type's compatibility rules before checking normalized
  output. A missing file, a broken reference or a duplicate identity needs a
  project-level check even if each individual JSON document validates.
  Report the file, JSON Pointer where applicable and reason. For example,
  `exercise/assets/index.json#/zorder/1` can refer to a missing sprite.
- Compare JSON as values. Preserve meaningful array order and file bytes.
  Archive timestamps, compression and JSON formatting have no model meaning.
  An in-place edit may leave unrelated legacy files untouched.

## Consuming the same revision offline

Pin the Builder checkout or the Go module revision. The private npm package
version is a placeholder. The revision identifies the contract, independently
of any application's version. Schema IDs are stable identifiers, never URLs
to fetch. Register every `*/*.schema.json` by its own `$id` before compiling
an entry point. Resolve relative references against the containing schema ID.
Use one revision per registry. If SPX moves, pin its source revision alongside
the Builder revision and supply those same resources locally.

- **JavaScript** — link `@xbuilder/project-spec` to this directory or install a
  local npm tarball. Use Ajv2020. See the [GUI consumer](../gui/src/models/spec.test.ts).
- **Go** — require `github.com/goplus/builder/project-spec` at a commit or module tag.
  For a local checkout, replace that module with this directory. Read from
  `projectspec.Schemas` using `io/fs`. The [Go test](schema_test.go) shows offline
  registration. Import `github.com/goplus/builder/project-spec/tests` in test code
  for `tests.Fixtures` (an embedded file system). Both packages use only
  the standard library outside their own tests.

Run `go test ./...` here and `pnpm exec vitest run src/models/spec.test.ts`
in `gui/`. Both consume [schema cases](tests/cases.json). Each case gives the
schema path without its suffix, a JSON value and the expected validity.
The [round-trip fixture](tests/roundtrip.json) supplies input and expected
normalized values. Load the game standalone and at the course's specified root,
set Hero's x coordinate to `editX`, and compare the exported sprite with
`expectedSprite`. Import the video with invalid dimensions and compare its
export with `expectedVideo`. Guided text and course code must survive reopening.
In a separate sound-rename case, merge `game.animation.sprite` into the
sprite input, supply the referenced frame and sound, rename the sound to
`renameTo` and compare the jump animation with `expected`.

Update the relevant prose, schemas and examples in the same PR as any
contract change. Language-specific models, validation libraries and code
generation belong to consumers.
