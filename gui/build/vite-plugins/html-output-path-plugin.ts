import type { Plugin } from 'vite'

// Vite emits HTML entries at their path relative to the project root. This
// plugin moves selected HTML files to public-facing paths, e.g. from
// `src/apps/xbuilder/widgets/spx-runner/frame.html` to `widgets/spx-runner-frame.html`.
// Asset URLs in the HTML are absolute, so they stay valid after moving.

export function createHtmlOutputPathPlugin(paths: Record<string, string>): Plugin {
  return {
    name: 'html-output-path',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      for (const [from, to] of Object.entries(paths)) {
        const output = bundle[from]
        if (output == null || output.type !== 'asset') throw new Error(`HTML output ${from} not found`)
        // Rolldown does not support assigning to `bundle`, so re-emit the HTML instead.
        delete bundle[from]
        this.emitFile({ type: 'asset', fileName: to, source: output.source })
      }
    }
  }
}
