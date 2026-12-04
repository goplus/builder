import { describe, expect, it, vi } from 'vitest'
import { DiagnosticSeverity, type ILSPClient, type ITextDocument, type IXGoProject } from '@/components/xgo-code-editor'
import { RuntimeOutputKind, type Runtime } from '../runtime'
import { SpxDiagnosticsProvider } from './diagnostics'

vi.mock('@/models/common/hash', () => ({ hashFiles: async () => 'current-files' }))

describe('SPX diagnostic origins', () => {
  it.each([
    { start: 0, end: 4, renderedStart: 1 },
    { start: 4, end: 4, renderedStart: 4 }
  ])('preserves origins, source ranges and raw quick-fix data ($start:$end)', async ({ start, end, renderedStart }) => {
    const id = { uri: 'file:///Lita.spx' }
    const runtime = {
      on: () => () => {},
      filesHash: 'current-files',
      outputSnapshot: [
        {
          kind: RuntimeOutputKind.Error,
          message: 'runtime failure',
          source: { textDocument: id, range: { start: { line: 1, column: 2 }, end: { line: 1, column: 3 } } }
        }
      ]
    } as unknown as Runtime
    const files = {}
    const project = { exportFiles: () => files } as IXGoProject
    const lspDiagnostic = {
      range: { start: { line: 0, character: start }, end: { line: 0, character: end } },
      severity: 1,
      message: 'missing step argument',
      code: 'missing-step-argument',
      source: 'spxls',
      data: { fixId: 'add-step-argument', context: { uri: id.uri } }
    }
    const originalDiagnostic = structuredClone(lspDiagnostic)
    const lspClient = {
      workspaceDiagnostic: async () => ({
        items: [
          {
            uri: id.uri,
            kind: 'full',
            items: [lspDiagnostic]
          }
        ]
      })
    } as unknown as ILSPClient
    const textDocument = {
      id,
      getLineContent: () => 'step',
      getValue: () => 'step\n',
      getOffsetAt: ({ column }: { column: number }) => column - 1,
      getPositionAt: (offset: number) => ({ line: 1, column: offset + 1 })
    } as unknown as ITextDocument
    const provider = new SpxDiagnosticsProvider(runtime, lspClient, project)
    try {
      const diagnostics = await provider.provideDiagnostics({ textDocument, signal: new AbortController().signal })
      expect(diagnostics).toEqual([
        {
          range: { start: { line: 1, column: 1 }, end: { line: 1, column: 5 } },
          severity: DiagnosticSeverity.Error,
          message: 'runtime failure',
          origin: 'runtime',
          lspDiagnostic: null
        },
        {
          range: { start: { line: 1, column: renderedStart }, end: { line: 1, column: 5 } },
          severity: DiagnosticSeverity.Error,
          message: 'missing step argument',
          origin: 'static',
          sourceRange: { start: { line: 1, column: start + 1 }, end: { line: 1, column: end + 1 } },
          lspDiagnostic
        }
      ])
      expect(diagnostics[1].lspDiagnostic).toBe(lspDiagnostic)
      expect(diagnostics[1].lspDiagnostic?.data).toBe(lspDiagnostic.data)
      expect(lspDiagnostic).toEqual(originalDiagnostic)
    } finally {
      provider.dispose()
    }
  })
})
