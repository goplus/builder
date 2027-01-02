import { afterEach, describe, expect, it, vi } from 'vitest'
import { FS } from '@/models/common/fs'
import { fromConfig, fromText, toText } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { CodeChangeKind, CompletionProvider, DocumentBase, getTextDocumentId } from '@/components/xgo-code-editor'
import { XGoLSPClient } from '@/components/xgo-code-editor/lsp/xgo-lsp-client'
import type { MainMessage, WorkerMessage } from '@/components/xgo-code-editor/lsp/worker'
import Mutex from '@/utils/mutex'
import { History } from '@/components/editor/common/history'
import { TutorialCodeEditorProject } from './code-editor'

async function setup() {
  const project = new PlaygroundLessonProject(new FS())
  await project.load({
    metadata: project.export().metadata,
    files: {
      'index.json': fromConfig('index.json', {
        project: { type: 'spx', root: 'project' },
        inEditorPath: '',
        copilotContext: ''
      }),
      [mainLessonFilePath]: fromText(mainLessonFilePath, 'onStart => {}')
    }
  })
  const mutex = new Mutex()
  const history = new History(project, mutex)
  const adapter = new TutorialCodeEditorProject(project, history)
  return { project, history, mutex, adapter }
}

describe('Tutorial code editor', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('exports current unsaved code and participates in lesson undo and redo', async () => {
    const { project, history, mutex, adapter } = await setup()
    expect(adapter.exportFiles()).toBe(adapter.exportFiles())
    const owner = adapter.getCodeOwner(mainLessonFilePath)!
    owner.setCode('onStart => { showMessage "hello" }', CodeChangeKind.User)
    await mutex.runExclusive(() => {})
    expect(await toText(adapter.exportFiles()[mainLessonFilePath]!)).toContain('hello')
    await history.undo()
    expect(owner.getCode()).toBe('onStart => {}')
    await history.redo()
    expect(owner.getCode()).toContain('hello')
    project.dispose()
  })

  it('sends current model files before requests', async () => {
    const { project, adapter } = await setup()
    const sent: MainMessage[] = []
    const terminate = vi.fn()
    class LanguageWorker extends EventTarget {
      terminate = terminate
      postMessage(message: MainMessage) {
        sent.push(message)
        if (message.type !== 'lsp' || !('id' in message.message)) return
        const reply: WorkerMessage = {
          type: 'lsp',
          message: {
            jsonrpc: '2.0',
            id: message.message.id,
            result: message.message.method === 'initialize' ? { capabilities: {} } : null
          }
        }
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: reply })))
      }
    }
    vi.stubGlobal('Worker', LanguageWorker)
    const client = new XGoLSPClient(adapter)
    client.init()
    project.setLessonCode('onStart => { showMessage "current" }')
    await client.textDocumentHover(
      {},
      { textDocument: getTextDocumentId(mainLessonFilePath), position: { line: 0, character: 15 } }
    )
    const hoverIndex = sent.findIndex((m) => m.type === 'lsp' && m.message.method === 'textDocument/hover')
    expect(hoverIndex).toBeGreaterThan(-1)
    const fileMessages = sent.slice(0, hoverIndex).filter((m) => m.type === 'files')
    expect(new TextDecoder().decode(fileMessages.at(-1)!.files[mainLessonFilePath]!.content)).toContain('current')
    client.dispose()
    expect(terminate).toHaveBeenCalledOnce()
    project.dispose()
  })

  it('offers Tutorial framework completions without a separate static documentation entry', async () => {
    const { adapter } = await setup()
    const client = new XGoLSPClient(adapter)
    vi.spyOn(client, 'getCompletionList').mockResolvedValue({
      isIncomplete: false,
      items: [
        {
          label: 'showMessage',
          data: { definition: { package: 'github.com/goplus/builder/tools/tutorial', name: 'Lesson.showMessage' } },
          documentation: 'Show a message'
        },
        {
          label: 'undocumentedAPI',
          data: { definition: { package: 'github.com/goplus/builder/tools/tutorial', name: 'Lesson.undocumentedAPI' } }
        }
      ],
      documentationResolver: null
    })
    const provider = new CompletionProvider(client, new DocumentBase())
    const result = await provider.provideCompletion(
      {
        textDocument: { id: getTextDocumentId(mainLessonFilePath), getLineContent: () => '' } as any,
        signal: new AbortController().signal
      },
      { line: 1, column: 1 }
    )
    expect(result.items).toEqual([
      expect.objectContaining({ label: 'showMessage' }),
      expect.objectContaining({ label: 'undocumentedAPI', documentation: null })
    ])
    client.dispose()
  })
})
