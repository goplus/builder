/// <reference types="vitest" />

import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { ViteEjsPlugin } from 'vite-plugin-ejs'
import browserslistToEsbuild from 'browserslist-to-esbuild'

import { createAppHtmlEntryPlugin } from './build/vite-plugins/app-html-entry-plugin.js'
import { createVercelOutputPlugin } from './build/vite-plugins/vercel-output-plugin.js'
import { createHtmlPublicPathPlugin } from './build/vite-plugins/html-public-path-plugin.js'
import { getDefaultLang } from './build/lang.js'
import pageMeta from './src/apps/xbuilder/page-meta.json' with { type: 'json' }

const require = createRequire(import.meta.url)
const resolve = (dir: string) => path.join(__dirname, dir)
const xbuilderEnvDir = resolve('src/apps/xbuilder')

function getSpecRevision(env: Record<string, string>) {
  const sha = env.PROJECT_SPEC_REVISION
  if (sha && /^[0-9a-f]{40}$/.test(sha)) return sha
  try {
    return execFileSync('bash', [resolve('build/project-spec-revision.sh')], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: 'pipe'
    }).trim()
  } catch {
    return ''
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, xbuilderEnvDir, '')
  const defaultLang = getDefaultLang(env.VITE_DEFAULT_LANG)
  const vercelProxiedApiBaseURL =
    env.VITE_VERCEL_PROXIED_API_BASE_URL == null ? null : env.VITE_VERCEL_PROXIED_API_BASE_URL

  // Widget scripts are loaded by other sites with stable URLs, e.g. `/widgets/xbuilder-runner.js`.
  const widgetScripts = ['xbuilder-runner', 'xgo-code-editor']
  // Widget pages are embedded by widget scripts, which locate them by public paths.
  const widgetPages = {
    'widgets/xbuilder-runner-frame.html': 'src/apps/xbuilder/widgets/xbuilder-runner/frame.html'
  }
  const input: Record<string, string> = {
    main: resolve('index.html'),
    'xbuilder-runner': resolve('src/apps/xbuilder/widgets/xbuilder-runner/index.ts'),
    'xbuilder-runner-frame': resolve(widgetPages['widgets/xbuilder-runner-frame.html']),
    'xgo-code-editor': resolve('src/apps/xbuilder/widgets/xgo-code-editor/index.ts')
  }
  if (mode === 'development') {
    // Open http://localhost:5173/src/apps/xbuilder/widgets/dev.html to test widgets during development.
    input['widget-dev'] = resolve('src/apps/xbuilder/widgets/dev.html')
  }

  return {
    envDir: xbuilderEnvDir,
    define: { 'import.meta.env.VITE_SPEC_REVISION': JSON.stringify(getSpecRevision(env)) },
    plugins: [
      createAppHtmlEntryPlugin(resolve('src/apps/xbuilder/index.html')),
      createHtmlPublicPathPlugin(widgetPages),
      vue(),
      tailwindcss(),
      ViteEjsPlugin({ defaultLang, pageMeta: pageMeta[defaultLang] }),
      createVercelOutputPlugin({
        headers: [
          {
            source: '/(.*)',
            headers: [
              {
                key: 'Cache-Control',
                value: 'public, max-age=300'
              },
              {
                key: 'Cross-Origin-Embedder-Policy',
                value: 'require-corp'
              },
              {
                key: 'Cross-Origin-Opener-Policy',
                value: 'same-origin'
              }
            ]
          },
          {
            source: '/widgets/(.*)',
            headers: [
              {
                key: 'Cache-Control',
                value: 'public, max-age=300'
              }
            ]
          },
          {
            // Let pages that enable COEP embed the runner frame.
            source: '/widgets/xbuilder-runner-frame.html',
            headers: [
              {
                key: 'Cross-Origin-Resource-Policy',
                value: 'cross-origin'
              }
            ]
          },
          {
            source: '/assets/(.*)',
            headers: [
              {
                key: 'Cache-Control',
                value: 'public, max-age=31536000, immutable'
              }
            ]
          },
          {
            source: '/spx_(.*)',
            headers: [
              {
                key: 'Cache-Control',
                value: 'public, max-age=31536000, immutable'
              }
            ]
          }
        ],
        rewrites: [
          {
            source: '/api/(.*)',
            destination: vercelProxiedApiBaseURL == null ? null : `${vercelProxiedApiBaseURL}/$1`
          },
          {
            source: '/(.*)',
            destination: '/index.html'
          }
        ]
      })
    ],
    resolve: {
      alias: {
        '@': resolve('src'),
        '@docs': resolve('../docs'),
        // import.meta.glob needs an alias to expand wildcards under a package name.
        '@xbuilder/project-spec': path.dirname(require.resolve('@xbuilder/project-spec/package.json'))
      }
    },
    build: {
      target: browserslistToEsbuild(),
      rolldownOptions: {
        input,
        output: {
          entryFileNames: (chunkInfo: { name: string }) => {
            if (widgetScripts.includes(chunkInfo.name)) return 'widgets/[name].js'
            return 'assets/[name]-[hash].js'
          }
        }
      }
    },
    optimizeDeps: {
      // Keep the worker and WASM URLs relative to the installed package.
      exclude: ['@xgo-pkgs/sb2xbp'],
      include: [`monaco-editor/esm/vs/editor/editor.worker`]
    },
    test: {
      pool: 'threads',
      environment: 'happy-dom',
      // By default, Vitest lets Node load vue-konva, so its internal import of 'konva' bypasses Vite's alias.
      // Inlining vue-konva lets Vite resolve that import to Konva's browser entry using the alias below.
      server: { deps: { inline: ['vue-konva'] } },
      alias: [
        // Use Konva's browser entry in happy-dom; its Node entry requires the optional native `canvas` package.
        { find: /^konva$/, replacement: resolve('node_modules/konva/lib/index.js') },
        // Alias for `monaco-editor` to avoid `Failed to resolve entry for package "monaco-editor"`, for details: https://github.com/vitest-dev/vitest/discussions/1806
        {
          find: /^monaco-editor$/,
          replacement: resolve('node_modules/monaco-editor/esm/vs/editor/editor.api')
        }
      ],
      coverage: {
        provider: 'v8',
        reporter: ['text-summary', ['lcov', { projectRoot: resolve('..') }]],
        include: ['src/**/*.{ts,js,vue}'],
        exclude: [
          'src/**/*.d.ts',
          'src/assets/wasm/**',
          'src/**/test.ts',
          // Copied third-party code; its XBuilder adapters remain covered.
          'src/utils/snippet-parser/**',
          'src/components/xgo-code-editor/ui/completion/fuzzy/**'
        ]
      }
    },
    server: {
      headers: {
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Opener-Policy': 'same-origin',
        // For the runner frame page, so pages that enable COEP can embed it, as in deployments. The COEP header
        // above also applies to the widget dev page, which embeds the frame from another origin when opened on
        // `[::1]`, so the browser would block the frame there without this header.
        'Cross-Origin-Resource-Policy': 'cross-origin'
      },
      proxy: (() => {
        const target = env.VITE_DEV_PROXIED_API_BASE_URL
        if (!target) return undefined
        return {
          '/api': {
            target,
            changeOrigin: true,
            rewrite: (path: string) => path.replace(/^\/api/, '')
          }
        }
      })()
    }
  }
})
