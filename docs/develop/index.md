# Develop XBuilder

### Project Structure

- **`/docs`**: Documentations for XBuilder.
- **`/project-spec`**: Shared project specification, schemas and conformance tests.
- **`/scripts`**: Scripts for building, deploying, or other automation tasks.
- **`/gui`**: Front-end project.
- **`/tools`**: Other independent tools that XBuilder depends on.
- **`/tutorial`**: Tutorial content for learning in XBuilder.

### Environment Requirements

The [root package.json](../../package.json) pins the pnpm version. The [pnpm workspace](../../pnpm-workspace.yaml)
shares one lockfile across `gui/`, `project-spec/` and the packages under `tools/*`. The tutorial books in `tutorial/` keep their own lockfile.

See the [GUI setup guide](../../gui/README.md#environment-requirements) for Node.js and Go requirements
and [local package development](../../gui/README.md#update-local-tool-packages) for the shared TypeScript checks.
Each Go module specifies its Go version in its `go.mod`.

### Project Maintenance

- [Issue Management](./issue-management.md)
- [Maintaining the project specification](../../project-spec/CONTRIBUTING.md)

### Frontend Development

- [Component initialization with queries](./gui-component-initialization.md)
- [GUI Apps](./gui-apps.md)
- [Account Local Debugging](./account-local-debugging.md)
- [Maintaining the Default Game Project](../../skills/xbuilder-default-project/SKILL.md)
