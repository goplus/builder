import { describe, expect, it, vi } from 'vitest'
import type * as lsp from 'vscode-languageserver-protocol'
import { DefinitionKind, makeAdvancedMarkdownString, makeBasicMarkdownString, type ITextDocument } from './common'
import { CompletionProvider, InsertTextFormat } from './completion'
import { DocumentBase } from './document-base'
import type { ILSPClient, LSPCompletionList } from './lsp/types'

type ResolveDocumentation = NonNullable<LSPCompletionList['documentationResolver']>

function provideCompletion(
  items: lsp.CompletionItem[],
  resolve: ResolveDocumentation,
  documentBase = new DocumentBase()
) {
  const getCompletionList: ILSPClient['getCompletionList'] = async () => ({
    isIncomplete: false,
    items,
    documentationResolver: resolve
  })
  const provider = new CompletionProvider({ getCompletionList } as ILSPClient, documentBase)
  const textDocument = { id: { uri: 'file:///main.xgo' }, getLineContent: () => '' } as unknown as ITextDocument
  return provider.provideCompletion({ textDocument, signal: new AbortController().signal }, { line: 1, column: 1 })
}

describe('CompletionProvider', () => {
  it('keeps snippets and inline documentation and loads deferred documentation on demand', async () => {
    const definition = { package: 'main', name: 'pick' }
    const detail = makeBasicMarkdownString('Curated documentation')
    const insertSnippet = 'pick ${1:value}'
    const deferredItem: lsp.CompletionItem = { label: 'pick', data: { definition } }
    const resolveDocumentation = vi.fn<ResolveDocumentation>()
    resolveDocumentation.mockResolvedValue({ kind: 'markdown', value: 'Resolved documentation' })
    const documentBase = new DocumentBase([
      {
        definition,
        detail,
        insertSnippet,
        kind: DefinitionKind.Function,
        categories: [],
        overview: 'func pick(value int)'
      }
    ])
    const {
      items: [deferred, inline]
    } = await provideCompletion(
      [deferredItem, { label: 'preview', documentation: 'Inline preview' }],
      resolveDocumentation,
      documentBase
    )
    expect(resolveDocumentation).not.toHaveBeenCalled()
    expect(deferred).toMatchObject({
      definition,
      insertText: insertSnippet,
      insertTextFormat: InsertTextFormat.Snippet,
      documentation: detail
    })
    expect(inline.documentation).toEqual(makeAdvancedMarkdownString('Inline preview'))
    expect(inline.resolveDocumentation).toBeNull()

    const signal = new AbortController().signal
    const documentation = makeAdvancedMarkdownString('Resolved documentation')
    expect(await deferred.resolveDocumentation?.(signal)).toEqual(documentation)
    expect(resolveDocumentation).toHaveBeenCalledExactlyOnceWith({ signal }, deferredItem)
    expect(resolveDocumentation.mock.calls[0][1]).toBe(deferredItem)

    expect(await deferred.resolveDocumentation?.(signal)).toEqual(documentation)
    expect(resolveDocumentation).toHaveBeenCalledOnce()
  })

  it('reuses documentation returned after cancellation', async () => {
    const rawItem = { label: 'pick' }
    let finish!: (documentation: string) => void
    const reply = new Promise<string>((resolve) => {
      finish = resolve
    })
    const resolveDocumentation = vi.fn<ResolveDocumentation>().mockReturnValue(reply)
    const {
      items: [item]
    } = await provideCompletion([rawItem], resolveDocumentation)

    const controller = new AbortController()
    const first = item.resolveDocumentation!(controller.signal)
    controller.abort()
    finish('Resolved documentation')
    await expect(first).rejects.toBe(controller.signal.reason)

    expect(await item.resolveDocumentation?.(new AbortController().signal)).toEqual(
      makeAdvancedMarkdownString('Resolved documentation')
    )
    expect(resolveDocumentation).toHaveBeenCalledExactlyOnceWith({ signal: controller.signal }, rawItem)
  })

  it('keeps documentation when an overlapping request returns no documentation', async () => {
    let finish!: () => void
    const emptyReply = new Promise<null>((resolve) => {
      finish = () => resolve(null)
    })
    const resolveDocumentation = vi
      .fn<ResolveDocumentation>()
      .mockReturnValueOnce(emptyReply)
      .mockResolvedValue('Resolved documentation')
    const {
      items: [item]
    } = await provideCompletion([{ label: 'pick' }], resolveDocumentation)
    const signal = new AbortController().signal
    const documentation = makeAdvancedMarkdownString('Resolved documentation')

    const first = item.resolveDocumentation!(signal)
    expect(await item.resolveDocumentation?.(signal)).toEqual(documentation)
    finish()
    expect(await first).toEqual(documentation)
    expect(await item.resolveDocumentation?.(signal)).toEqual(documentation)
    expect(resolveDocumentation).toHaveBeenCalledTimes(2)
  })
})
