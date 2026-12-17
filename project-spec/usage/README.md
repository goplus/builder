# Using the specification

The npm package and Go module provide the JSON schemas and shared test
data for the [Project specification](../README.md).

## Install this revision

We currently identify specification releases by commit hash. This is a
temporary scheme. We plan to adopt numeric release versions in the future.

The page header links to the most recent commit that changed `project-spec/`.
Both commands use the first nine characters of that commit’s hash.
Use the same revision for the documentation, schemas and test data.

```sh
npm install --save-exact @xbuilder/project-spec@0.0.0-g<short-sha>
```

```sh
go get github.com/goplus/builder/project-spec@<short-sha>
```

Preview revisions may be unavailable through npm or Go module proxies.
On a local preview, “Local base” identifies the committed snapshot.
Local edits may differ from the installed files.

## Validating JSON files

To validate a Game Project’s `assets/index.json`, use
[`game/index.schema.json`](../game/index.schema.json). It references
`../spx/index.schema.json` for the underlying SPX stage rules.
Your validator needs both schemas and any schemas they reference.

Load the schemas from the installed package and register each by its
`$id` before compiling the schema for the file you want to check.

- **JavaScript** — load `*/*.schema.json` from `@xbuilder/project-spec` and
  register them with a Draft 2020-12 validator such as Ajv2020.
- **Go** — read `*/*.schema.json` from `projectspec.Schemas` using `io/fs`.

The validator resolves each `$ref` relative to the containing schema’s
`$id`. With all schemas registered locally, validation needs no network
access. Schema IDs stay the same across revisions, so use one revision
per validator.

## Conformance tests

Use these two data files to check your implementation. They contain test
inputs and expected results. Supply the project files and media required
by each scenario in your test runner. In Go, import
`github.com/goplus/builder/project-spec/tests` and read both files from
`tests.Fixtures`.

**Schema validation** — For each entry in [cases.json](../tests/cases.json),
append `.schema.json` to `schema`, validate `value` against that schema and
compare the result with `valid`.

**Reading, editing and exporting** — Use [roundtrip.json](../tests/roundtrip.json)
for the following scenarios.

- **Guided lesson** — Export and reopen the lesson as an XBP. Check the project
  type, entry point and exact prompt text, including the trailing newline.
- **Game** — Set Hero’s x coordinate to `editX`. Validate the exported stage
  against `game/index.schema.json` and check that the fields in `stage`
  retain their values. `exampleStage` shows one valid result. Validate the
  exported sprite against `game/sprite.schema.json` and check the fields
  listed in `expectedSprite`. Additional fields are allowed.
- **Sound rename** — Merge `game.animation.sprite` into the original sprite,
  supply the referenced frame and the sound named `boing`, then rename
  the sound to `renameTo`.
  In `game.animation.expected`, `up` is one possible exported costume name.
  Check that both endpoints of `jump` refer to the costume with ID `img-5`
  and compare the remaining fields with the example.
- **Playground lesson** — Place `playground.embeddedMetadata` at
  `<project.root>/builder-meta.json` and repeat the game edit under
  `project.root`. Reopen the lesson and check Hero’s position and the lesson
  source text. The lesson type is `playground-lesson`. The embedded project
  retains its own type (`game`), display name and art style. Check that the
  video named `intro` retains its ID and dimensions and that its `path`
  resolves to the original video data.

[Test data: cases.json](../tests/cases.json)

[Test data: roundtrip.json](../tests/roundtrip.json)
