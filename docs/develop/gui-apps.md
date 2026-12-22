# GUI Apps

`gui` maintains multiple browser apps in the same package. It currently has:

- `xbuilder`: the main XBuilder product app.
- `account`: the Account Web facade, including hosted sign-in pages.

They are split at the app-entry level, but share the same codebase, package
scripts, UI primitives, API helpers, styles, linting, type-checking, and build
tooling.

## Why Multiple Apps

The apps have different runtime roles.

`xbuilder` is the product app. It owns editor, community, tutorials, widgets,
and the main OAuth client flow. When it needs a user to sign in, it starts an
OAuth request against the Account backend and lets `/account/oauth/authorize`
decide whether hosted sign-in is needed.

`account` is the hosted Account facade. It serves pages under the Account
origin, such as `/sign-in`, and talks to Account APIs through same-origin
`/api/*` paths. It does not need the full XBuilder app bootstrap, product
routes, widgets, editor setup, or other main-app-only plugins.

Keeping both apps in one codebase gives us two useful properties:

- Account UI can reuse Builder UI components, API clients, styles, linting,
  type-checking, and deployment conventions.
- Account can still be built and served as an independent static frontend, with
  its own Vite config and runtime origin.

## App Layout

App-specific code lives under `gui/src/apps`:

```text
gui/src/apps/
├── account/
│   ├── index.html
│   ├── main.ts
│   ├── App.vue
│   ├── router.ts
│   └── pages/
└── xbuilder/
    ├── index.html
    ├── main.ts
    ├── App.vue
    ├── router.ts
    └── pages/
```

The root `gui/index.html` is only a thin Vite entry placeholder. The real
HTML documents are maintained beside each app. `createAppHtmlEntryPlugin`
replaces the placeholder with the selected app HTML during Vite dev/build:

- `vite.config.ts` selects `src/apps/xbuilder/index.html`.
- `vite.config.account.ts` selects `src/apps/account/index.html`.

This keeps Vite's normal single-root entry behavior while letting each app own
its document metadata and script entry. Each app keeps its localized metadata in
`page-meta.json`, and Vite renders it into the HTML at build time using the
site's default language (`VITE_DEFAULT_LANG`, either `en` or `zh`).

## Shared Code

The apps share normal `gui/src` modules:

- `components/ui/*` for reusable UI primitives. See the [UI library guide](../../gui/src/components/ui/README.md#overlays) for overlay naming, component selection and provider responsibilities.
- `apis/account/*` for Account-facing API and OAuth helpers.
- `utils/*`, `stores/*`, app styles, polyfills, and other common utilities when
  they are genuinely app-independent.

App-specific pages, routers, and bootstraps should stay under `src/apps/<app>`.
Shared code should not assume it is running in only one app unless the module
name or path makes that ownership explicit.

The Account app intentionally has a smaller bootstrap in `src/apps/account/main.ts`.
It sets up only what Account currently needs, such as dayjs, i18n, and router.
The main XBuilder app continues to use the broader shared setup because it needs
product-level plugins such as editor-related setup, Sentry, VueQuery, and radar.

## Build and Deployment

The main app uses `vite.config.ts`. The Account app uses `vite.config.account.ts`
and the package scripts:

```sh
npm run dev:account
npm run build:account
```

For the test Account facade, `gui/build/Dockerfile.account` builds the
Account bundle and serves it through Nginx. `gui/build/nginx.account.conf`
serves the static frontend and proxies `/api/*` to the test Builder backend's
`/account/*` API paths.

This means the browser sees a normal Account facade origin, while Account
frontend code can consistently call same-origin `/api/*`.

## Widgets

The `xbuilder` app also builds widgets: web components that other sites load to
embed XBuilder content. See [Embedding XBuilder](../embedding/index.md) for how
they are used. Their code lives under `src/apps/xbuilder/widgets`.

- Widget scripts are separate entries in `vite.config.ts`, emitted at stable
  `/widgets/*.js` URLs so other sites can reference them.
- A widget that runs XBuilder code on another site, such as `xbuilder-runner`,
  keeps a thin element on the host page and runs the app in a frame page on the
  XBuilder origin, talking to it through `postMessage`. The frame page is
  another HTML entry kept beside its code and served at a public path under
  `/widgets/`. It uses the same setup as the main app.
- The frame page sends `Cross-Origin-Resource-Policy: cross-origin`, so pages
  that enable cross-origin isolation can embed it. The dev server, Nginx and
  Vercel configurations all set this header.
- `widgets/dev.html` is a development page for trying widgets locally,
  including cross-origin embedding.

## Maintenance Notes

- Keep app-owned pages, routers, and bootstraps under `src/apps/<app>`.
- Put reusable UI and API helpers in shared directories only when they are not
  tied to one app's runtime assumptions.
- Prefer same-origin `/api/*` calls inside the Account app. Let deployment or
  dev-server proxying decide where those requests go.
- When adding another app, give it its own `src/apps/<app>/index.html`,
  `main.ts`, router, and Vite config entry selection instead of making the
  existing app bootstrap branch on runtime flags.
- For localized page metadata, add `page-meta.json` beside the app's `index.html`.
  In the app's Vite config, pass `defaultLang` and `pageMeta[defaultLang]`
  to the HTML template through `ViteEjsPlugin` as `defaultLang` and `pageMeta`.
