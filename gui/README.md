# XBuilder GUI

## Environment Requirements

- **Node.js**: ^24.11.1
- **pnpm**: ^11.9.0
- **Go**: >= 1.26.5

## Install Dependencies

If pnpm is not available, install it by following the [official pnpm installation guide](https://pnpm.io/installation).

```bash
pnpm install
```

## Run the Project in Development Mode

```bash
pnpm run dev
```

### Update local tool packages

The GUI installs `@xbuilder/spxls` and `@xbuilder/tutorial` as local `file:` dependencies.
After adding, removing, or replacing package files, including course-authoring Markdown, reinstall from `gui/`
to sync the installed files. Stop the running dev server before restarting Vite with a fresh dependency cache.

```bash
pnpm install --frozen-lockfile
pnpm exec vite --force
```

Vite reads the updated package after restart. Reload the browser page if it still shows the previous version.
Use `pnpm run dev --force` if you also need the normal WASM and tutorial book build steps.

## Development Standards

### Code Styles

#### Naming Convention

- For variables/functions/types: follow ESLint rule `@typescript-eslint/naming-convention`. For things "defining the shape" like class, interface, etc., use CamelCase. For "instances" like a regular variable, use camelCase.
- For filenames/folders: use CamelCase for Vue component files, use kebab-case for others.

#### Exports

- Use default export for Vue components. Use named export for all other cases.

#### Type Checks

- Do not ignore TypeScript errors. Try not to use `any`.
- Type Checks are run on PR (`vue-tsc`).

#### ESLint Rules

- ESLint rules can be ignored in some cases, but with Code Review.
- ESLint is run on PR.

#### Format

Use the NPM script `format` to format your code with Prettier:

```shell
pnpm run format
```

Format on PR for changed files is required. You can also turn on the feature Format on Save in VSCode.

### Component Standards

1. CamelCase naming
2. The order of tags is unified as `<script>, <template>, <style>`
3. Use the Composition API for coding
4. defineProps should use type declaration
5. Child components that are tightly coupled with the parent component should be prefixed with the parent component's name, e.g., SpriteList, SpriteListItem, SpriteListItemButton
