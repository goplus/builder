# Develop XBuilder

### Project Structure

- **`/docs`**: Documentations for XBuilder.
- **`/scripts`**: Scripts for building, deploying, or other automation tasks.
- **`/gui`**: Front-end project.
- **`/tools`**: Other independent tools that XBuilder depends on.
- **`/tutorial`**: Tutorial content for learning in XBuilder.

### Environment Requirements

The [root package.json](../../package.json) pins the pnpm version. The [pnpm workspace](../../pnpm-workspace.yaml)
shares one lockfile across `gui/` and the packages under `tools/*`. The tutorial books in `tutorial/` keep their own lockfile.

See the [GUI setup guide](../../gui/README.md#environment-requirements) for Node.js and Go requirements
and [local package development](../../gui/README.md#update-local-tool-packages) for the shared TypeScript checks.
Each Go module specifies its Go version in its `go.mod`.

### Project Maintenance

- [Issue Management](./issue-management.md)

### Frontend Development

- [GUI Apps](./gui-apps.md)
- [Account Local Debugging](./account-local-debugging.md)
- [Maintaining the Default Project](../../skills/xbuilder-default-project/SKILL.md)
- [Writing and Reviewing Lesson Copy](../../skills/xbuilder-course-writing/SKILL.md)
- [Writing and Reviewing Editor Copy](../../skills/xbuilder-editor-writing/SKILL.md)

Maintain both writing skills and the shared UI writing guide in this repository. To update `goplus/xbuilder-courses`, sync the entire `skills/xbuilder-course-writing/` directory from a reviewed Builder commit, including its references, and record the source commit with the sync. Editor guidance stays in Builder.
