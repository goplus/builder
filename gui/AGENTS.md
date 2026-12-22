# Development Guidelines for GUI

This document provides development guidelines and coding standards for AI agents working on the GUI project.

## Comments and JSDoc

* Keep comments sparse and concise. Add them only when the code and types do not clearly convey the information, such as non-obvious behavior, constraints, side effects, compatibility requirements, or the reasoning behind an implementation. Do not restate what the code already says.
* Use JSDoc where it adds useful context to an API, type, or property. Keep simple descriptions concise, and use a multi-line JSDoc comment when behavior, limitations, or usage boundaries need explanation.
* Put property documentation immediately above the property:

  ```ts
  type ImageOptions = {
    /** Maximum width in pixels. */
    maxWidth: number
  }
  ```

* Document a function parameter at its definition, next to the parameter, rather than using an `@param` tag:

  ```ts
  declare function loadImage(
    /** Image URL or data URL to load. */
    source: string,
    /** Optional signal used to cancel loading. */
    signal?: AbortSignal
  ): Promise<Image>
  ```

* Document return values and exceptions only when their caller-facing meaning is not clear from the function description and type. Use `@returns` for a meaningful return case that cannot be inferred, and `@throws` for an exceptional error callers need to handle specially. Omit routine return values and errors.
* Use tags such as `@deprecated` when they convey lifecycle information that callers need to know. Do not add tags mechanically.
* Use `TODO` for known follow-up work and `NOTE` for important context or caveats. Include an issue or reference link when one is available and useful.

## TypeScript Development

### Null vs Undefined

* Use `null` to represent the absence of a value. Avoid using `undefined`.

* Compare values with `null` with loose equality (`==` / `!=`) to check for absence.

	Avoid boolean checks like `if (value)` or `if (!value)` for null checks, as they can produce unexpected behavior with falsy values.

* Use strict equality (`===` / `!==`) for all other comparisons.

### Import Order

Keep import statements in order:

1. External libraries
2. Internal libraries: from base to specific, e.g., from `utils` to `models` to `components`
3. Local files: relative paths starting with `./` or `../`

### Third-Party Dependencies

* For dependency bugs, check for an upstream fix first and prefer a compatible upgrade over a local workaround.

### Component Initialization

For asynchronous component state and cross-component readiness, see [Initializing GUI components with queries](../docs/develop/gui-component-initialization.md).

### Progress Reporting

* Use `src/utils/progress.ts` to construct, pass, and consume progress.

### String Length Validation

* Use native `string.length`, browser input constraints, and `z.string().max()` for ordinary frontend input validation,
  following the app's existing validation and feedback patterns.
* Use `getStringLengthInCodePoints` only when frontend logic must exactly match backend/OpenAPI Unicode code point
  semantics, or when slicing, truncating, or constructing hard-budget strings such as LLM/API payloads.
* Count after submission-time normalization such as `trim()`. Use byte or source-file-size checks for explicit byte or
  payload-size limits.

### Asset URLs

* For widget-safe full asset URLs, use `new URL('...', import.meta.url).href` instead of `import x from './file.ext?url'`.

### Naming Conventions

* Use `PascalCase` for the following:
	- Class names
	- Interface names
	- Type alias names
	- Enum names and enum members
	- Vue component names

### Browser Storage Keys

* Prefix new `localStorage` and `sessionStorage` keys with `builder-`.
* Use the remainder of the key to identify the owning feature and stored state, for example `builder-user` or `builder-account-pending-authorization`.
* Migrate existing keys gradually when changing their owning storage logic. Do not rename unrelated existing keys solely for consistency.

### App Env and Configuration

* App env belongs to the app that owns it. Define app-specific env values under `src/apps/<app>/env.ts` and app-specific `.env*` files under `src/apps/<app>/`.

* Code that does not clearly belong to a single app must not import a concrete app env module such as `@/apps/xbuilder/env` or `@/apps/account/env`.
  Instead, the shared module should define the smallest configuration interface it needs, then expose an explicit configuration surface such as:
	- a setter on an exported singleton, for example an API client `setBaseUrl(...)`;
	- a `provide` / `inject` pair for Vue component trees;
	- a function parameter when the dependency is local to one operation.

* App entry and setup code under `src/apps/<app>/` is responsible for reading that app's env and passing only the required values into shared modules.

* Code that is clearly app-owned, especially files under `src/apps/<app>/`, may import and consume that app's env directly when that is simpler.

* Keep shared module configuration narrow. Avoid passing a whole app env object into shared business logic when the module only needs one or two values.

### Identifier Resolution

When working with backend unique string identifiers such as `username`, project owner, and project name, distinguish unresolved identifiers from canonical identifiers.

* Route params, query params, manual user input, and JWT-derived identifiers are unresolved unless the current task establishes a stronger guarantee.

* Backend-issued values from HTTP API responses are canonical.

* Prefer explicit unresolved names with an `Input` suffix.

* In models and resolved state, names like `owner`, `name`, and `username` should refer to canonical values.

* Keep normal strict and case-sensitive equality (`===` / `!==`) for consuming identifiers. Do not spread ad hoc case-normalization logic across comparison sites.

* Resolve unresolved identifiers at clear boundaries before consuming them. Typical resolution boundaries include project loading, user loading, and other backend-backed fetches.

* Avoid storing unresolved identifiers on long-lived models as if they were already canonical. Prefer passing unresolved identifiers as load or resolve parameters, then writing canonical values onto the model after resolution.

* Downstream logic should consume canonical values for behavior-sensitive checks such as ownership checks, permission checks, project reuse checks, and local-cache decisions.

* Cache keys and similar identity-scoping data may intentionally use unresolved identifiers when that preserves stable session scoping.

## TypeScript Testing

* Use `describe` to group related tests.
* When a test needs time to pass, prefer fake timers scoped to that test or suite. Restore real timers during cleanup.
* For asynchronous work, await completion or an observable state change instead of sleeping for a fixed duration. When testing races, control the order in which promises settle.
* Check `src/utils/test.ts` for general utility functions.
* Use `MockProject` from `src/models/common/test.ts` for project models and `makeProject` from `src/apis/project-test.ts` for project API data.
* If test cases fail due to minor issues, fix them in the source code.
* If test cases fail due to complex reasons, leave the test case unchanged and add a comment explaining the issue.
* When running test cases, use the `--run` option to disable watch mode and get notified when tests finish. For example: `pnpm run test -- --run src/components/editor/common/editing.test.ts` or `pnpm exec vitest --run src/components/editor/common/editing.test.ts` runs tests in `editing.test.ts` in non-watch mode.
* It's OK to use type assertions like `as any` or `as unknown` to bypass type errors if you are sure of the types, but try to avoid them if possible.
* Avoid data sharing among test cases. Each test case should be independent and not rely on the state set by another test case.

## Static Checks and Formatting

* `pnpm run type-check` runs TypeScript type checking.
* `pnpm run lint` runs ESLint.
* `pnpm run test` runs unit tests.
* Run the appropriate checks when making large changes and there are no pending TODOs that would cause static checks to fail.
* Use Prettier (`pnpm exec prettier --write <file>`) for code formatting after making changes.

## Vue Component Development

* For shared UI components and overlay APIs, follow the [UI library naming and usage guide](src/components/ui/README.md#overlays). Keep that guide in sync when changing overlay terminology or provider responsibilities.
* In non-test code, add a comment for every `await nextTick()` explaining which Vue render or DOM update it waits for.
* Generate accessibility info for interactive elements using `v-radar` directive. It sets `aria-label` from `name`, so do not add a separate `aria-label` to the same element.
* Before adding Radar metadata, read `src/utils/radar/README.md` for its naming and accessibility conventions.
* Keep Vue SFC sections in this logical order when applicable: optional `<script>`, `<script setup>`, `<template>`, then optional `<style>`.
* Use the optional `<script>` section for definitions that belong to the same component but can be reused across multiple component instances, such as constants or helper functions.

## Styling Preferences

### Defaults

* Use Tailwind as the default for local layout and surface styling.
* Use native scrollbars by default. In compact areas such as sidebars and popovers, consider `UIScrollArea` when the space taken by a native scrollbar would disrupt the layout (for example, by forcing cards onto another row).
* Keep styles local to the page/feature/component. Do not move local styles into `src/app.css`.
* Prefer readable template utilities and remove redundant local style blocks when they no longer improve clarity.
* Prefer direct template utilities over local `@apply` blocks when the styles are only used by one or two template nodes.
* If local authored styles are still needed, use plain CSS.

### Boundaries and Source of Truth

* Keep `src/app.css` limited to Tailwind entry setup, theme bridge, and rare project-wide utilities.
* Keep `src/components/ui/global.css` and `src/components/ui/reset.css` as the base reset/foundation layer (Tailwind preflight stays disabled).
* The global CSS layer order is `theme, base, components, utilities`, declared in `index.html`.
* Keep `--ui-*` tokens as the source of truth.
* In Tailwind classes, prefer bridged semantic tokens (for example `text-text`, `text-title`, `bg-primary-100`).
* In `src/app.css`, the `@theme inline` declarations for `--color-*`, `--font-*`, `--radius-*`, `--shadow-*`, `--spacing-*` and `--text-*` are Tailwind theme tokens only, not runtime CSS variables.
  In handwritten CSS, only use runtime source variables such as `--ui-color-*`, do not reference those intermediate names with `var(--color-...)`, `var(--radius-...)`, etc.

### Responsive and Theme Rules

* Keep breakpoints in `src/app.css` aligned with `src/components/ui/responsive.ts`.
* Use only `tablet`, `desktop`, and `desktop-large` responsive names.
* Prefer responsive CSS/Tailwind variants over `useResponsive()`; keep `useResponsive()` for non-style runtime logic.
* Keep Tailwind theme namespaces reset to project tokens only (color, shadow, font, text, radius, etc.).

### When Local CSS Is Better

* Keep local CSS for `:deep(...)`, generated content, third-party DOM overrides, and complex stateful widgets.
* Keep a small local CSS rule for structural selectors that are awkward in template logic (for example nested `:last-child` rules) instead of encoding them with hard-to-read dynamic class expressions.
* Prefer plain local CSS over complex Tailwind descendant/arbitrary selectors for cross-component or slot-content styling.
* Preserve semantic hook classes used by parent selectors or slots (for example `.corner-menu`, `.course-item-mini`).
* For newly added components, avoid introducing `:deep(...)` selectors and cross-file hook classes when possible, since they increase maintenance cost.
* Do not force full Tailwind conversion when a small local style block is clearer.

### Practical Styling Notes

* For root-class overrides and utility conflicts:
	- For business components, external root `class` overrides are allowed by default. If utility conflicts need an explicit winner, prefer adding Tailwind's important modifier at the usage site (for example `rounded-md!`, `w-32!`) instead of expanding the component API. This keeps intent explicit, usage concise, and matches the fact that business components rarely need nested override chains.
	- For most UI components, `twMerge` and `@layer components` are set up so external utilities or custom classes can override root classes in the common case without special handling, though edge cases can still exist.
* Avoid non-equivalent Tailwind simplifications for flex values. In particular, `flex: 1 1 0` is not equivalent to Tailwind `flex-1` (`flex: 1 1 0%`), so do not simplify between them unless the layout behavior has been verified. Likewise, do not simplify `flex: 0 0 auto` to `shrink-0`; use the equivalent `flex-none` when that shorthand is desired.
* Prefer `style` / `:style` for one-off values when clearer than Tailwind arbitrary utilities. For example, prefer `style="box-shadow: 0 24px 32px -16px rgba(0, 0, 0, 0.1)"` over a long arbitrary utility such as `shadow-[0_24px_32px_-16px_rgba(0,0,0,0.1)]`.
* For important/non-obvious background assets, prefer TS imports and inline `backgroundImage` binding.
* Keep fixed utility classes in `class`; reserve `:class` for stateful/dynamic parts only.
* In plain `<style scoped>`, flatten `:deep(...)` selectors (for example `.preview :deep(svg)`) so the final selector structure and specificity stay obvious.
* Do not use native CSS nesting in plain `<style>` / `<style scoped>` blocks; use flat selectors to avoid browser compatibility issues.
* Keep single-use values local; only add setup variables when reused/computed or clearly improving readability.

### XBuilder UI Writing Guidelines

Read the [Shared Writing Principles](../docs/writing/principles.md) and [XBuilder UI Writing Guidelines](../docs/writing/ui-writing-guidelines.md) before writing or reviewing interface copy.

* Review new or changed interface copy against both guides and the implementation, including when implementing a feature.
* When handing off copy drafts or itemized review findings, use a table with one row per UI string and display condition. Keep Chinese and English together. This is a handoff format, not a prerequisite for implementing a feature.
  * Draft: UI location | Display condition | Chinese copy | English copy | Open questions
  * Review: UI location | Display condition | Current Chinese and English copy | Recommendation and rationale (keep or change) | Status
* Put unverified behavior in Open questions or Recommendation and rationale, not in user-facing copy. Use Not reviewed (未审核) by default; mark Accepted (审核采纳) only after the requester confirms.
* For copy-only drafts or reviews, leave product files unchanged unless the requester asks you to apply the copy.

## Browser Compatibility

This section describes how we handle browser compatibility in the GUI project.

### Target Browsers

We specify target browsers via the `browserslist` field in `package.json`. This configuration is used by various tools to determine which browser features need transpilation or polyfilling. You can list the final set of supported browsers by running `pnpm exec browserslist` in the project root.

### Build-time Transpilation

Vite is configured to respect the `browserslist` configuration and transpile modern JavaScript/TypeScript syntax to code that runs in the target browsers. This handles syntax-level compatibility automatically during the build process.

### Runtime Feature Detection

We use `eslint-plugin-compat` to detect usage of JavaScript APIs that are not supported in our target browsers and require runtime polyfills. This ESLint plugin warns us when we use features like `Promise.allSettled`, `Array.prototype.at`, or other APIs that may not be available in older browsers.

### Adding Polyfills

When `eslint-plugin-compat` reports an incompatible API usage, follow these steps:

1. **Install a polyfill library** that provides the missing feature (e.g., `core-js`, `scheduler`, or a feature-specific polyfill package).

2. **Import the polyfill in `src/polyfills.ts`**. This file serves as the central location for all runtime polyfills and is imported early in the application entry point.

3. **Configure ESLint to ignore the polyfilled feature** by adding it to the `settings.polyfills` array in `eslint.config.js`:

	```js
	{
		settings: {
			polyfills: ['featureName']
		}
	}
	```
