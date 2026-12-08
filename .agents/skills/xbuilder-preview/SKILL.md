---
name: xbuilder-preview
description: Run and verify an XBuilder project with Playwright, optionally using a local spx Web runtime
---

# Verify an XBuilder preview

Use the requested XBuilder URL, project, and expected result. Use `https://goplus-builder.qiniu.io` when the task
targets XBuilder staging. To start a local frontend, run `pnpm dev` from `gui/` and open the URL it prints.

Use Playwright with the signed-in browser context for the target environment. If sign-in is needed, let the user
complete it in the browser before continuing. If the configured Playwright MCP browser is unavailable, use an existing
local Playwright installation with a compatible browser.

## Open the test project

Open the specified project's detail page or editor and locate controls from the page's accessibility snapshot. For a
requested `.xbp` import, open the editor and use **Project menu**, **Import project file...**, and **Choose a file** in
the specified test project. Import replaces the project's contents. Start waiting for Playwright's file chooser before
clicking **Choose a file**, then pass the absolute file path to `chooser.setFiles()`. Wait for the editor to finish
loading.

## Select a local spx runtime

Use the supplied runtime directory directly. To create one from local spx source, run
`./tools/ispx/build-local-runtime.sh <spx-source-directory>` from an XBuilder checkout with that script. Follow the
Web asset prerequisites in `tools/ispx/README.md`. The script prints the directory to select.

Enable developer mode with `window.__xb_enable_dev_mode()`, open the avatar menu, and choose **Load local runtime...**.
The accessibility names are `Profile menu` and `Load local runtime`.
If the item is absent after enabling developer mode, report that the target does not expose the override.

Start waiting for the `filechooser` event before clicking **Load local runtime...**, then pass the single absolute
directory path to `chooser.setFiles()`. Wait for **Local runtime loaded.** before running the game. After starting it,
check that its iframe uses a URL under `/spx-runtime-preview/`. Use in-app navigation in the same tab to reuse the
selection for other projects. Choose **Use default runtime** in the avatar menu to restore the published runtime on the
next run.

## Run and verify

Click **Run** on the project page or in the editor and wait for the preview to start. Verify the requested behavior in
the game, such as a visible result, an expected log, or an AI response. Report the environment, project, runtime source,
and observed result. Capture the relevant console error or screenshot when it helps explain the outcome.
