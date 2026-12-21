import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as lsp from 'vscode-languageserver-protocol'
import type { RequestMessage, ResponseMessage } from '@xbuilder/spxls'
import { parseGoxMod } from '@/utils/xgo/gox-mod'
import { fromText } from '@/models/common/file'
import { ResourceReferenceKind, type ITextDocument } from '../common'
import { CompletionProvider } from '../completion'
import { DocumentBase } from '../document-base'
import type { IXGoProject } from '../project'
import type { PropertyRenamedEvent } from './types'
import type { MainMessage, WorkerMessage } from './worker'
import { XGoLSPClient } from './xgo-lsp-client'

function createProject(
  source = 'project .gox App example.com/framework',
  paths = ['main.gox', 'nested/Actor.gox', 'main.spx', 'index.json', 'gox.mod']
): IXGoProject {
  const files = Object.fromEntries(paths.map((path) => [path, fromText(path, path)]))
  return {
    classFramework: parseGoxMod(source).projects[0],
    getCodeFiles: () => ['main.gox', 'nested/Actor.gox'],
    getCodeOwner: () => null,
    exportFiles: () => files
  }
}

async function startClient(
  project = createProject(),
  replyTo?: (request: RequestMessage) => Pick<ResponseMessage, 'result' | 'error'> | null
) {
  const sent: MainMessage[] = []
  const workers: LanguageWorker[] = []
  class LanguageWorker extends EventTarget {
    constructor() {
      super()
      workers.push(this)
    }
    terminate() {}
    postMessage(message: MainMessage) {
      sent.push(message)
      if (message.type !== 'lsp' || !('id' in message.message)) return
      const reply: WorkerMessage = {
        type: 'lsp',
        message: {
          jsonrpc: '2.0',
          id: message.message.id,
          ...(replyTo?.(message.message) ?? {
            result: message.message.method === 'initialize' ? { capabilities: {} } : null
          })
        }
      }
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: reply })))
    }
  }
  vi.stubGlobal('Worker', LanguageWorker)
  const client = new XGoLSPClient(project)
  onTestFinished(() => client.dispose())
  client.init()
  await client.textDocumentHover({}, { textDocument: { uri: 'file:///main.gox' }, position: { line: 0, character: 0 } })
  const files = sent.filter((message) => message.type === 'files').at(-1)!.files
  return { files, client, worker: workers[0], sent }
}

describe('XGo language client', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('negotiates literal quick fixes and sends code action requests through the existing connection', async () => {
    const { client, sent } = await startClient()
    const initialize = sent.find((message) => message.type === 'lsp' && message.message.method === 'initialize')
    expect(initialize).toMatchObject({
      type: 'lsp',
      message: {
        params: {
          capabilities: {
            textDocument: { codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix'] } } } }
          }
        }
      }
    })
    const params = {
      textDocument: { uri: 'file:///main.gox' },
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } },
      context: { diagnostics: [], only: ['quickfix'] }
    }
    await client.textDocumentCodeAction({}, params)
    expect(sent.at(-1)).toMatchObject({ type: 'lsp', message: { method: 'textDocument/codeAction', params } })
  })

  describe('completion documentation', () => {
    const params = {
      textDocument: { uri: 'file:///main.gox' },
      position: { line: 0, character: 0 }
    }

    it.each([
      { state: 'enabled', completionProvider: { resolveProvider: true } },
      { state: 'disabled', completionProvider: { resolveProvider: false } },
      { state: 'omitted', completionProvider: {} }
    ])('honors resolveProvider when $state', async ({ completionProvider }) => {
      const supportsResolve = completionProvider.resolveProvider === true
      const item = {
        label: 'Sprintf',
        sortText: '01',
        ...(supportsResolve ? { data: ['opaque', '9007199254740993'] } : { documentation: 'Inline documentation' })
      }
      const { client, sent } = await startClient(createProject(), (request) => {
        switch (request.method) {
          case 'initialize':
            return { result: { capabilities: { completionProvider } } }
          case 'textDocument/completion':
            return { result: [item] }
          case 'completionItem/resolve':
            return { result: { ...item, documentation: 'Resolved documentation' } }
          default:
            return null
        }
      })
      const initialize = sent.find((message) => message.type === 'lsp' && message.message.method === 'initialize')
      expect(initialize).toMatchObject({
        message: {
          params: {
            capabilities: {
              textDocument: { completion: { completionItem: { resolveSupport: { properties: ['documentation'] } } } }
            }
          }
        }
      })

      const list = await client.getCompletionList({}, params)
      expect(list.items).toEqual([item])
      expect(sent.at(-1)).toMatchObject({ message: { method: 'textDocument/completion' } })
      const { documentationResolver } = list
      if (!supportsResolve) {
        expect(documentationResolver).toBeNull()
        return
      }

      expect(await documentationResolver?.({}, list.items[0])).toBe('Resolved documentation')
      expect(sent.at(-1)).toMatchObject({ message: { method: 'completionItem/resolve', params: item } })
    })

    it('resolves an item without data on demand and caches missing documentation', async () => {
      const rawItem: lsp.CompletionItem = { label: 'case', kind: lsp.CompletionItemKind.Keyword }
      const { client, sent } = await startClient(createProject(), (request) => {
        switch (request.method) {
          case 'initialize':
            return { result: { capabilities: { completionProvider: { resolveProvider: true } } } }
          case 'textDocument/completion':
            return { result: [rawItem] }
          case 'completionItem/resolve':
            return { result: request.params }
          default:
            return null
        }
      })
      const provider = new CompletionProvider(client, new DocumentBase())
      const textDocument = { id: params.textDocument, getLineContent: () => '' } as unknown as ITextDocument
      const signal = new AbortController().signal
      const {
        items: [item]
      } = await provider.provideCompletion({ textDocument, signal }, { line: 1, column: 1 })
      expect(sent.at(-1)).toMatchObject({ message: { method: 'textDocument/completion' } })

      expect(await item.resolveDocumentation?.(signal)).toBeNull()
      expect(sent.at(-1)).toMatchObject({ message: { method: 'completionItem/resolve', params: rawItem } })

      const sentBeforeRevisit = sent.length
      expect(await item.resolveDocumentation?.(signal)).toBeNull()
      expect(sent).toHaveLength(sentBeforeRevisit)
    })

    it('resolves documentation using the session that retried completion', async ({ onTestFinished }) => {
      const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
      onTestFinished(() => warning.mockRestore())
      const item = { label: 'Sprintf', data: '456' }
      let initializeCount = 0
      const { client, sent } = await startClient(createProject(), (request) => {
        switch (request.method) {
          case 'initialize':
            initializeCount++
            return { result: { capabilities: { completionProvider: { resolveProvider: initializeCount > 1 } } } }
          case 'textDocument/completion':
            return initializeCount === 1
              ? { error: { code: lsp.ErrorCodes.ServerNotInitialized, message: 'Server not initialized' } }
              : { result: [item] }
          case 'completionItem/resolve':
            return { result: { ...item, documentation: 'Resolved documentation' } }
          default:
            return null
        }
      })

      const requestStart = sent.length
      const { items, documentationResolver } = await client.getCompletionList({}, params)
      expect(sent.slice(requestStart).filter((message) => message.type === 'lsp')).toMatchObject([
        { message: { method: 'textDocument/completion', params } },
        { message: { method: 'initialize' } },
        { message: { method: 'initialized' } },
        { message: { method: 'textDocument/completion', params } }
      ])
      expect(items).toEqual([item])
      expect(await documentationResolver?.({}, items[0])).toBe('Resolved documentation')
      expect(sent.at(-1)).toMatchObject({ message: { method: 'completionItem/resolve', params: item } })
    })

    it('drops a resolve reference after the language server restarts', async ({ onTestFinished }) => {
      const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
      onTestFinished(() => warning.mockRestore())
      const item = { label: 'Sprintf', data: '123' }
      let restarted = false
      const { client, sent } = await startClient(createProject(), (request) => {
        switch (request.method) {
          case 'initialize':
            restarted = false
            return { result: { capabilities: { completionProvider: { resolveProvider: true } } } }
          case 'textDocument/completion':
            return { result: [item] }
          case 'completionItem/resolve':
            return restarted
              ? { error: { code: lsp.ErrorCodes.ServerNotInitialized, message: 'Server not initialized' } }
              : { result: { ...item, documentation: 'Resolved documentation' } }
          default:
            return null
        }
      })
      const oldList = await client.getCompletionList({}, params)
      restarted = true
      expect(await oldList.documentationResolver?.({}, oldList.items[0])).toBeNull()
      expect(sent.at(-1)).toMatchObject({ message: { method: 'completionItem/resolve' } })

      const currentList = await client.getCompletionList({}, params)
      const sentBeforeStaleResolve = sent.length
      expect(await oldList.documentationResolver?.({}, oldList.items[0])).toBeNull()
      expect(sent).toHaveLength(sentBeforeStaleResolve)
      expect(await currentList.documentationResolver?.({}, currentList.items[0])).toBe('Resolved documentation')
    })
  })

  it('serializes framework configuration before sending it to the Worker', async () => {
    const { sent } = await startClient(
      createProject(`// Application framework
project main.spx Game github.com/goplus/spx/v4 math
class -embed *.spx SpriteImpl
import ai github.com/goplus/builder/tools/ai
`)
    )
    expect(sent[0]).toEqual({
      type: 'initialize',
      classFrameworkConfig:
        'project main.spx Game github.com/goplus/spx/v4 math\nclass -embed *.spx SpriteImpl\nimport ai github.com/goplus/builder/tools/ai\n'
    })
  })

  it('synchronizes gox files and JSON metadata by default', async () => {
    const { files } = await startClient()
    expect(Object.keys(files)).toEqual(['main.gox', 'nested/Actor.gox', 'index.json'])
  })

  it('includes the project and work class sources of the project framework', async () => {
    const paths = [
      'main.scene',
      'nested/Second.scene',
      'nested/Actor.actor',
      'main_other.gox',
      'nested/Widget_other.gox',
      'script.gox',
      'assets/index.json',
      'assets/image.png',
      'gox.mod',
      'unregistered.spx'
    ]
    const { files } = await startClient(
      createProject(
        `project main.scene Scene example.com/scene
class *.actor Actor
`,
        paths
      )
    )
    expect(Object.keys(files)).toEqual(paths.slice(0, 7))
  })

  it('does not treat an implicit project registration as matching all files', async () => {
    const { files } = await startClient(createProject('project example.com/implicit'))
    expect(Object.keys(files)).toEqual(['main.gox', 'nested/Actor.gox', 'index.json'])
  })

  it.each(['Game', 'Course'])(
    'uses the configured %s project class for properties and rename events',
    async (className) => {
      const { client, worker } = await startClient(createProject(`project .gox ${className} example.com/framework`))
      const getProperties = vi.spyOn(client, 'workspaceExecuteCommandXGoGetProperties').mockResolvedValue([])
      await client.getProperties({}, '')
      expect(getProperties).toHaveBeenLastCalledWith({}, { target: className })
      await client.getProperties({}, 'Actor')
      expect(getProperties).toHaveBeenLastCalledWith({}, { target: 'Actor' })
      await client.getProperties({}, '', { excludeNotRecommended: true })
      expect(getProperties).toHaveBeenLastCalledWith({}, { target: className, excludeNotRecommended: true })

      const events: PropertyRenamedEvent[] = []
      client.onPropertyRenamed((event) => events.push(event))
      for (const target of [className, 'Actor']) {
        const message: WorkerMessage = {
          type: 'lsp',
          message: {
            jsonrpc: '2.0',
            method: 'textDocument/xgo.propertyRenamed',
            params: { target, oldName: 'score', newName: 'points' }
          }
        }
        worker.dispatchEvent(new MessageEvent('message', { data: message }))
      }
      expect(events).toEqual([
        { target: '', oldName: 'score', newName: 'points' },
        { target: 'Actor', oldName: 'score', newName: 'points' }
      ])
    }
  )

  it('identifies resource links by their resource URI', async () => {
    const client = new XGoLSPClient(createProject())
    onTestFinished(() => client.dispose())
    const range = { start: { line: 0, character: 5 }, end: { line: 0, character: 11 } }
    vi.spyOn(client, 'textDocumentDocumentLink').mockResolvedValue([
      { target: 'spx://resources/sounds/beep', range, data: { kind: ResourceReferenceKind.StringLiteral } },
      { target: 'spx://resources/videos/intro', range, data: { kind: ResourceReferenceKind.AutoBinding } },
      { target: 'file:///other.gox', range, data: { kind: ResourceReferenceKind.StringLiteral } },
      { target: 'file:///README.md', range },
      { target: 'github.com/goplus/spx/v4?Game', range }
    ])
    expect(await client.getResourceReferences({}, { uri: 'file:///main.gox' })).toEqual([
      {
        resource: { uri: 'spx://resources/sounds/beep' },
        range: { start: { line: 1, column: 6 }, end: { line: 1, column: 12 } },
        kind: ResourceReferenceKind.StringLiteral
      },
      {
        resource: { uri: 'spx://resources/videos/intro' },
        range: { start: { line: 1, column: 6 }, end: { line: 1, column: 12 } },
        kind: ResourceReferenceKind.AutoBinding
      }
    ])
  })
})
