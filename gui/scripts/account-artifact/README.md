# Account Demo UI reference

From `gui/`, regenerate the standalone HTML artifact with:

```powershell
$env:ACCOUNT_ARTIFACT_TEMP = 'D:/AAA-WORK/CodeX-other/builder-account-artifact/temp'
node scripts/export-account-artifact.mjs
```

The exporter builds and mounts the actual Demo components in Happy DOM, captures
the existing states, and embeds the project CSS, fonts, and SVG assets. It does
not call account services. `ACCOUNT_ARTIFACT_TEMP` must point to a task-specific
scratch directory outside the repository. Existing scratch contents are preserved.

Output: [`docs/product/account-demo-ui-reference.html`](../../../docs/product/account-demo-ui-reference.html).
Open the file directly in a browser; the design reference needs no server or
network access. The prominent “点击交互 · 体验 Demo” button opens
`http://localhost:5176/prototype` in a new tab. Set `ACCOUNT_DEMO_URL` when
generating to point it to a deployed Demo instead.

H03, H06, H12, and H14 remain empty because the Demo does not implement those
pages. The H14 product return illustration is not an Account Web page.
H05 uses the Demo's current title, “自定义新账号信息”. H02 is shown after cancelling
or closing verification, or through the Demo settings; it does not interrupt
the normal verification flow.
