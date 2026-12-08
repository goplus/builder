# Preview a local spx build

Prepare the normal Web runtime in the spx repository with `make setup-web MODE=normal`. When testing changes to the
Godot Web engine, run `make build-web MODE=normal` from the same source tree before exporting it.
The export uses the prepared Web assets and rebuilds the spx tools in `GOPATH/bin`.

Run the build script from the XBuilder repository.

```sh
./tools/ispx/build-local-runtime.sh /path/to/spx
```

Select only runtime folders you built or trust. XBuilder runs their HTML and JavaScript in the same origin as your
signed-in session.

The command prints the directory to select. In XBuilder, enable developer mode with `window.__xb_enable_dev_mode()` and
choose **Load local runtime...** from the profile menu. Wait for the runtime to finish loading, then run a game from its
project page or editor. The selection applies to new runs in this browser tab as you navigate between projects in
XBuilder. To restore the published runtime, choose **Use default runtime** in the profile menu.

Use an existing test project or import an `.xbp` once to check a specific game.

Use the [xbuilder-preview skill](../../.agents/skills/xbuilder-preview/SKILL.md) to verify a preview with Playwright.
