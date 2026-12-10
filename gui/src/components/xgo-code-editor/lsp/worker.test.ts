// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as lsp from 'vscode-languageserver-protocol'
import type { XGoLanguageServer } from '@xbuilder/spxls'
import type { xgoGetProperties } from '@xbuilder/spxls/protocol'
import { startWorker } from './test'

describe('XGo language server Worker', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('disposes in-process server instances when the test finishes', async ({ onTestFinished }) => {
    const message = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } }
    let server: XGoLanguageServer | null = null
    // Register first so this check runs after the harness disposes its servers.
    onTestFinished(() => expect(server?.handleMessage(message)).toBeInstanceOf(Error))
    await startWorker({})
    const result = NewXGoLanguageServer(
      () => ({}),
      () => {}
    )
    if (result instanceof Error) throw result
    server = result
    expect(server.handleMessage(message)).toBeNull()
  })

  it('resolves symbol documentation when the client opts in', async () => {
    const { request, capabilities } = await startWorker(
      {
        'main.xgo': `// Pick returns the given value.
func Pick(value int) int { return value }
var fn func(int) int = Pick
`
      },
      { completionItemCapabilities: { resolveSupport: { properties: ['documentation'] } } }
    )
    expect(capabilities.completionProvider?.resolveProvider).toBe(true)

    const result = await request<lsp.CompletionItem[] | lsp.CompletionList>('textDocument/completion', {
      textDocument: { uri: 'file:///main.xgo' },
      position: { line: 2, character: 'var fn func(int) int = Pi'.length }
    })
    const items = Array.isArray(result) ? result : result.items
    const item = items.find((item) => item.label === 'Pick')
    expect(item).toBeDefined()
    expect(item?.documentation).toBeUndefined()

    const resolved = await request<lsp.CompletionItem>('completionItem/resolve', item!)
    expect(resolved).toEqual({
      ...item,
      documentation: { kind: 'markdown', value: expect.stringContaining('returns the given value') }
    })
  })

  it('offers the standard library imports when no restrictions are configured', async () => {
    const { request } = await startWorker({ 'main.xgo': 'import "f\n' })
    const result = await request<lsp.CompletionList | lsp.CompletionItem[]>('textDocument/completion', {
      textDocument: { uri: 'file:///main.xgo' },
      position: { line: 0, character: 9 }
    })
    const items = Array.isArray(result) ? result : result.items
    expect(items.map((item) => item.label)).toEqual(expect.arrayContaining(['net/http', 'syscall/js']))
  })

  it('analyzes ordinary XGo without a class framework registration', async () => {
    const { request, command, setFiles } = await startWorker({
      'main.xgo': 'type Counter struct { Value int }\nvar title = "hello"\nprintln title\n'
    })
    const diagnostics = () => request<lsp.WorkspaceDiagnosticReport>('workspace/diagnostic', { previousResultIds: [] })
    expect((await diagnostics()).items).toContainEqual(expect.objectContaining({ uri: 'file:///main.xgo', items: [] }))
    const hover = await request<lsp.Hover>('textDocument/hover', {
      textDocument: { uri: 'file:///main.xgo' },
      position: { line: 2, character: 9 }
    })
    expect(JSON.stringify(hover.contents)).toContain('string')
    expect(await command<xgoGetProperties.Result>('xgo.getProperties', { target: 'Counter' })).toContainEqual(
      expect.objectContaining({ name: 'Value', type: 'int', kind: 'field' })
    )
    setFiles({ 'main.xgo': 'println unknownValue\n' })
    expect(JSON.stringify(await diagnostics())).toContain('unknownValue')
  })
})
