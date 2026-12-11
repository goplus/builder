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

## Debug the ispx host in Chromium

The `VITE_ISPX_DEBUG` flag in `src/apps/xbuilder/.env.*` controls the debug build. It defaults to `false`, and staging
sets it to `true`. Development uses the staging env file, so `pnpm run dev` enables the flag.
Run `pnpm run dev --mode <mode>` to select another mode. The Docker image workflow sets `VITE_MODE=staging`. Web builds
with no `VITE_MODE` set use `production`.

The Docker image build prepares both ispx variants. Vercel builds the debug variant when the flag is enabled. When
building locally outside the dev server, run `./build-ispx-debug.sh` before `pnpm run build` for a mode with debugging
enabled.

The debug build uses Go 1.26.5 and writes `ispx-debug.wasm` and its content-addressed source map to `src/assets/wasm/`.
The web build publishes the map next to the fingerprinted Wasm. In Chromium DevTools, open **Sources**, locate the Go
files under `go/github.com/goplus/`, and set a breakpoint before running a project. To debug host initialization, set
the breakpoint and reload the page with DevTools open.

The map covers the Go implementation of the ispx host, the spx engine package and bridge, the ixgo interpreter, and
XBuilder's AI packages.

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
