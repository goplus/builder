import type { Plugin } from 'vite'

// Serves HTML entries kept under `src/` at public paths, in both dev and build,
// e.g. `src/apps/xbuilder/widgets/xbuilder-runner/frame.html` at `/widgets/xbuilder-runner-frame.html`.
// Scripts in these HTML files should use absolute paths, as the page URL differs from the file path in dev.

export function createHtmlPublicPathPlugin(
  /** Maps public paths (relative to the output root) to HTML file paths (relative to the project root). */
  paths: Record<string, string>
): Plugin {
  const publicToSource = new Map(Object.entries(paths).map(([to, from]) => ['/' + to, '/' + from]))
  return {
    name: 'html-public-path',
    // Run after Vite emits HTML entries.
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url != null) {
          const url = new URL(req.url, 'http://localhost')
          const source = publicToSource.get(url.pathname)
          if (source != null) req.url = source + url.search
        }
        next()
      })
    },
    generateBundle(_, bundle) {
      for (const [to, from] of Object.entries(paths)) {
        const output = bundle[from]
        if (output == null || output.type !== 'asset') throw new Error(`HTML output ${from} not found`)
        // Rolldown does not support assigning to `bundle`, so re-emit the HTML instead.
        delete bundle[from]
        this.emitFile({ type: 'asset', fileName: to, source: output.source })
      }
    }
  }
}
