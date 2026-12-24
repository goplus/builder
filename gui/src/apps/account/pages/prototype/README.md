# Account interactive demo

Open `/prototype` in the Account app. This frontend demo connects the 13 core
pages F01–F13 from [PR #3927's UI reference](https://github.com/goplus/builder/pull/3927/artifacts/3).
The navigation follows its four sections: sign-in, assisted authentication,
interruption and return, and platform layouts.

From `gui/`, start the preview with:

```sh
pnpm exec vite --config vite.config.account.ts --mode demo --host localhost --port 5174 --strictPort
```

Start at `/prototype?page=F01` and use the product controls to sign in, create
or bind an account, confirm authorization and return to the simulated app.
F01–F13 remain available as starting points for individual flows. The compact
header follows the active step; selecting an entry or “重新开始” resets its fixture.

Assisted authentication keeps the origin and helper visible side by side on wide
screens and stacks them on narrow screens. Copy the link, open it in the helper,
enter the code shown at the origin, and select a simulated provider result.
Return to the origin to check and confirm the result before binding or authorizing.
The copied URL also works in another tab on the same origin; local progress is
shared through a per-run, per-attempt BroadcastChannel message. Restarting an
attempt ignores results from its previous link.

The provider result modal replaces an external provider for the demo and includes
success, cancellation and failure. Password forms accept a nonempty fixture
username and password; `error` as the password demonstrates a validation failure.
Use fictional input only. Nothing is sent to an authentication service.

F09 includes a simulated caller for request recovery. F11 switches half/full
layouts, F12 supports local sign-out, and F13 switches web/system-window layouts
and provides a bound-account page after login. The previous 37-scene/159-state
review console is not mounted.

`core-pages.ts` defines the 13 visible pages and their representative fixtures.
The existing account components and [PR #3942's styles](https://github.com/goplus/builder/pull/3942)
are reused for the preview. The `demo` mode leaves the Account API proxy and
Sentry unconfigured. No Account APIs or third-party authentication are called.

See [the core page flow](../../../../../../docs/product/account-core-pages-demo.zh.md)
for responsibilities, the main flow and the boundary for this round.
