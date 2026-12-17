# Maintaining the project specification

## Contract changes

Update the [specification](../../project-spec/README.md), schemas and examples
in the same pull request. The reference page renders the specification READMEs
directly. Keep contributor instructions here.

Use level-two headings for sections and level-three headings for subsections.
In each project type chapter, group the rules under `## Metadata` and
`## Content`. Link a heading to a schema in
the same directory, for example `### [Stage](index.schema.json)`, to include
its field table after the section text. The schema filename supplies the
section anchor. Plain headings such as `## prompt.md` use the lowercase
title with periods removed and spaces replaced by hyphens. The [reader](../../gui/src/apps/xbuilder/pages/docs/project-spec/reference.ts)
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
rules, register its type in [portable metadata](../../project-spec/storage/builder-meta.schema.json)
and add shared test cases. If SPX moves to a separate repository, pin its
revision and include its schemas for offline validation.

Run `pnpm test` and `go test ./...` in `project-spec/` to check the
[shared cases](../../project-spec/tests/cases.json) in JavaScript and Go.
In `gui/`, run `pnpm exec vitest run src/models/spec.test.ts` to check model
exports and `pnpm exec vitest run src/apps/xbuilder/pages/docs/project-spec/reference.test.ts`
to check the reader.

## Publishing

The [publish workflow](../../.github/workflows/publish-project-spec.yml) runs on
changes to `project-spec/` on `goplus/builder:dev`. The checked-in package stays
private at `0.0.0`. Only the release job removes that guard and sets the npm
version to `0.0.0-g` plus the first nine characters of the last commit that
changed the directory. The workflow sets `latest` explicitly because hashes
have no chronological ordering.

This commit-based scheme is temporary. We plan to adopt numeric release
versions for the specification. Whether the shared Builder contract and
individual content formats will have separate version numbers remains open.

## Registry setup

The maintainer of the npm scope must arrange the first publication of
`@xbuilder/project-spec` and configure its
[trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub Actions.
Use owner `goplus`, repository `builder`, workflow `publish-project-spec.yml`,
no environment, and allow direct publishing. The job uses GitHub OIDC on a
hosted runner. It needs no long-lived npm token.

## Recovery

After fixing a registry or authorization error, rerun the failed job or
dispatch the workflow on `dev`. A rerun skips a version already in the
registry and refuses to move `latest` back to an older snapshot.
For local testing, use `npm pack` in `project-spec/` and install the tarball.
For Go, use a local module replacement.
