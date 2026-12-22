# Account facades demo

Open `/prototype` in the Account app. This is a frontend-only demonstration of
[PR #3927's UI reference](https://github.com/goplus/builder/pull/3927/artifacts/3),
reusing the identity card, brand assets and sign-in component styling from
[PR #3942](https://github.com/goplus/builder/pull/3942).

From `gui/`, start the independent preview with:

```sh
pnpm exec vite --config vite.config.account.ts --mode demo --host localhost --port 5174 --strictPort
```

The `demo` mode leaves the Account API proxy and Sentry unconfigured. The demo
does not call Account APIs or authenticate with providers. All account fixtures
and mutations are held in memory and reset when the selected scenario resets.

- The scene list includes the reference's 37 scenarios.
- The state index locates the 13 page groups and 159 reference states by F number.
- Environment selection previews desktop, mobile, WeChat, half-screen and iOS containers.
- The origin and assistance tabs share an in-memory simulated attempt. Copying
  the authentication link also allows testing assistance in a separate local tab;
  `BroadcastChannel` carries only demo status between tabs for the same demo attempt.
- Pairing codes stay out of the copied URL. Use the code displayed in the origin.
- Third-party results are selected in a separate demo modal. Account creation,
  binding, removal and consent remain separate user decisions.

`data.ts` contains reference identifiers and fixtures. `use-prototype.ts` owns
the simulated transitions. `PrototypeExperience.vue` and `PrototypeAssistant.vue`
render the account screens; `prototype.vue` owns the surrounding review controls.
The existing `/sign-in` page continues to use its original implementation.
