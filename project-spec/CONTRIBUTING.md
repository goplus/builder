# Maintaining the project specification

## Contract changes

Update the [specification](./README.md), schemas and examples
in the same pull request. The reference page renders the specification READMEs
directly. Keep contributor instructions here.

Use level-two headings for sections and level-three headings for subsections.
In each project type chapter, group the rules under `## Metadata` and
`## Content`. Link a heading to a schema in
the same directory, for example `### [Stage](index.schema.json)`, to include
its field table after the section text. The schema filename supplies the
section anchor. Plain headings such as `## prompt.md` use the lowercase
title with periods removed and spaces replaced by hyphens. The [reader](../gui/src/apps/xbuilder/pages/docs/project-spec/reference.ts)
displays standalone example links at the end of a section below its field table.
Put each link in its own paragraph. A JSON Pointer fragment selects a value
from a shared fixture. For example, the Guided Lesson chapter uses

```md
[Example: index.json](../tests/roundtrip.json#/guided/config)
```

For a standalone JSON example, use a path such as
`[Example: backdrops[0]](../examples/spx/backdrop.json)`. Each file under
`examples/<chapter>/<name>.json` is checked against
`<chapter>/<name>.schema.json`. Use the label prefix `Test data: ` for
whole conformance fixtures in the usage guide.

When adding a project type, document its content root, layout and compatibility
rules, register its type in [portable metadata](./storage/builder-meta.schema.json)
and add shared test cases. If SPX moves to a separate repository, pin its
revision and include its schemas for offline validation.

Run `pnpm test` and `go test ./...` in `project-spec/` to check the
[shared cases](./tests/cases.json) in JavaScript and Go.
In `gui/`, run `pnpm exec vitest run src/models/spec.test.ts` to check model
exports and `pnpm exec vitest run src/apps/xbuilder/pages/docs/project-spec/reference.test.ts`
to check the reader.

## Publishing

Set the package version in [package.json](./package.json)
when preparing a release. Use a numeric `MAJOR.MINOR.PATCH` version.
The package version covers the documentation, schemas and test data together.
The reader uses it for the header, source links and both installation commands.

The [publish workflow](../.github/workflows/publish-project-spec.yml) checks
pushes to `goplus/builder:dev` that change `project-spec/package.json`. It
compares the version before and after the entire push. Adding the package
counts as the first release. Other edits can accumulate until the next version
bump. Bump the version alongside any changes that consumers should receive
immediately.

The `project-spec-test` job checks JavaScript and Go on pull requests.
For a version change, the publish job pushes the Git tag
`project-spec/v<version>` for the Go module and publishes
`@xbuilder/project-spec@<version>` to npm from the same commit.

## Registry setup

The package must exist before you configure a
[trusted publisher](https://docs.npmjs.com/trusted-publishers/).
If it does not exist, a maintainer with permission to publish under
`@xbuilder` can reserve the name with a public placeholder. Use an empty
temporary directory to keep the first real version available for CI.

```sh
npm login
npm whoami
(
  cd "$(mktemp -d)" || exit 1
  echo '{"name":"@xbuilder/project-spec","version":"0.0.0","description":"Reserved for the XBuilder project specification"}' > package.json
  npm publish --access public --tag bootstrap
)
```

In the package settings on npmjs.com, add GitHub Actions as a trusted
publisher. Enter owner `goplus`, repository `builder` and workflow filename
`publish-project-spec.yml`. Leave the environment blank and allow direct
publishing with `npm publish`. No npm token is needed in GitHub.

Complete the first successful workflow publication within two days of
creating the trust configuration. If it expires, delete it and create it
again. Configure trust close to the first release.

## Recovery

After fixing a failure, select **Re-run failed jobs** on the original
GitHub Actions run. A retry can push the same tag at the same commit.
Git rejects attempts to move the tag, and npm rejects duplicate versions.
Check the registry before retrying if the upload result is unclear.
Runs targeting a different version from the one on `dev` are skipped.

For local testing, use `npm pack` in `project-spec/` and install the tarball.
For Go, use a local module replacement.
