# Account core pages

Open `/prototype` in the Account app. This frontend preview shows the 13 core
pages F01–F13 from [PR #3927's UI reference](https://github.com/goplus/builder/pull/3927/artifacts/3).
The navigation follows its four sections: sign-in, assisted authentication,
interruption and return, and platform layouts.

From `gui/`, start the preview with:

```sh
pnpm exec vite --config vite.config.account.ts --mode demo --host localhost --port 5174 --strictPort
```

Each navigation item shows one representative screen. Page selection uses
`/prototype?page=F01` through `F13`. The previous scenario list, state index,
environment controls, provider simulation modal and cross-tab synchronization
are not mounted. Product controls are inert while reviewing the core page designs.
Interactive walkthroughs will be connected in a later step.

`core-pages.ts` defines the 13 visible pages and their representative fixtures.
The existing account components and [PR #3942's styles](https://github.com/goplus/builder/pull/3942)
are reused for the preview. The `demo` mode leaves the Account API proxy and
Sentry unconfigured. No Account APIs or third-party authentication are called.

See [the core page flow](../../../../../../docs/product/account-core-pages-demo.zh.md)
for responsibilities, the main flow and the boundary for this round.
