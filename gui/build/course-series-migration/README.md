# Convert legacy XBuilder course series

Use the repository’s Node.js 24 runtime and install the `gui` dependencies with pnpm. Run the commands below from the repository root. The converter reads one legacy `.xbcs.zip` and creates a v4 `.xbc.zip` archive for Course Management. Keep the original exports for comparison and recovery.

```sh
node gui/build/course-series-migration/convert.ts old-series.xbcs.zip migrated-course.xbc.zip --order 1
(cd gui && pnpm exec vitest run build/course-series-migration/convert.test.ts)
```

Record each series' current sort order during export. The old application's v3 exporter omits it, so pass the recorded value with `--order`. When neither the command nor the archive supplies a value, Course Management assigns the order at import. Each conversion needs a fresh output path.

The archive keeps the series cover, unit boundaries and lesson order. Guided lessons carry the original entrypoint and prompt alongside copies of the example Game packages. Their editor entrypoints are redirected to the copied Games during import. Playground lessons carry the original file tree, including the tutorial program, media and embedded exercise. Import assigns lesson projects to the destination owner and generates their names from the destination course ID and lesson ordinal.

The converter also accepts older v1 and v2 Guided exports for rehearsal. A v1 lesson with legacy reference projects needs review because v4 only carries the Game opened by its entrypoint. Export the maintained series with the current legacy application.

## Rehearsal and cutover

1. Rehearse in an isolated environment. Use the frontend from [builder#3863](https://github.com/goplus/builder/pull/3863) with [the naming changes in PR #5](https://github.com/nighca/goplus-builder/pull/5), and the backend from [builder-backend#445](https://github.com/goplus/builder-backend/pull/445). PR #5 adds support for the `course.json` manifest emitted by this converter. The frontend in #3863 alone expects `course-series.json`. Import both kinds with **Create an initial release for every imported lesson** disabled and enabled. Verify private lessons with zero releases when disabled, and public lessons with one release when enabled.
2. Verify the course and unit order, covers and lesson titles. Follow previous and next lesson links across a unit boundary. Check a Guided entrypoint and its Copilot prompt. Run a Playground lesson and check that its media and embedded exercise load. Use separate learner sessions to confirm changes stay local. For each kind, verify that the learning URL follows the published files while author preview follows the draft.
3. Coordinate the editing pause and final exports with the course maintainers. Record series titles, order, unit and lesson counts from the legacy app. After the paired deployment, import the three final archives as new courses in Course Management with initial releases enabled. Compare the new courses to the recorded structure and repeat the learner checks before the maintainers resume edits.
4. If import reports an uncertain result or retained items, review the destination course and projects named in the error before retrying. Keep the legacy tables through the cutover and handle cleanup in the later migration tracked by [builder-backend#444](https://github.com/goplus/builder-backend/pull/444).
