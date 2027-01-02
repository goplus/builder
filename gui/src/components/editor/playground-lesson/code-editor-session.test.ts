import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, shallowRef } from 'vue'
import { createI18n } from '@/utils/i18n'
import { createReadinessScope, ReadinessProvider } from '@/utils/readiness'
import { FS } from '@/models/common/fs'
import { fromConfig, fromText } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import {
  getTextDocumentId,
  loadMonaco,
  useCodeEditor,
  useProvideCodeEditor,
  type CodeEditor,
  type Monaco
} from '@/components/xgo-code-editor'
import type { MainMessage, WorkerMessage } from '@/components/xgo-code-editor/lsp/worker'
import { History } from '@/components/editor/common/history'
import { useLessonCodeEditor } from './code-editor'

vi.mock('@/components/xgo-code-editor/monaco', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadMonaco: vi.fn()
}))

async function createProject() {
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
  return project
}

describe('Lesson Code Editor session', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('retains the code editor across views and preview and replaces it when the lesson changes', async () => {
    const project = await createProject()
    const session = shallowRef({ project, history: new History(project) })
    const modelDispose = vi.fn()
    const monaco = {
      editor: {
        createModel: vi.fn((text: string) => ({
          getValue: () => text,
          setValue: (value: string) => {
            text = value
          },
          onDidChangeContent: () => ({ dispose() {} }),
          dispose: modelDispose
        }))
      }
    } as unknown as Monaco
    vi.mocked(loadMonaco).mockRejectedValueOnce(new Error('Monaco load failed')).mockResolvedValue(monaco)
    const sent: MainMessage[] = []
    const terminate = vi.fn()
    class LanguageWorker extends EventTarget {
      terminate = terminate
      postMessage(message: MainMessage) {
        sent.push(message)
        if (message.type !== 'lsp' || !('id' in message.message) || message.message.method !== 'initialize') return
        const reply: WorkerMessage = {
          type: 'lsp',
          message: { jsonrpc: '2.0', id: message.message.id, result: { capabilities: {} } }
        }
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: reply })))
      }
    }
    vi.stubGlobal('Worker', LanguageWorker)
    const view = ref('program')
    const seen: CodeEditor[] = []
    const previewEditor = {} as CodeEditor
    const Consumer = defineComponent(() => {
      seen.push(useCodeEditor())
      return () => null
    })
    const Preview = defineComponent(() => {
      useProvideCodeEditor(() => previewEditor)
      return () => h(Consumer)
    })
    let query!: ReturnType<typeof useLessonCodeEditor>
    const Host = defineComponent(() => {
      query = useLessonCodeEditor(() => session.value)
      return () =>
        query.data.value == null ? null : view.value === 'preview' ? h(Preview) : h(Consumer, { key: view.value })
    })
    const readiness = createReadinessScope()
    const wrapper = mount(
      defineComponent(() => () => h(ReadinessProvider, { scope: readiness }, { default: () => h(Host) })),
      { global: { plugins: [createI18n({ lang: 'en' })] } }
    )
    expect(readiness.ready.value).toBe(false)
    await flushPromises()
    expect(query.error.value).not.toBeNull()
    expect(query.data.value).toBeNull()
    expect(readiness.ready.value).toBe(true)
    query.refetch()
    expect(query.error.value).toBeNull()
    expect(readiness.ready.value).toBe(false)
    await flushPromises()
    expect(readiness.ready.value).toBe(true)
    const editor = query.data.value!
    const documentId = getTextDocumentId(mainLessonFilePath)
    const document = editor.getTextDocument(documentId)
    expect(seen.at(-1)).toBe(editor)

    view.value = 'metadata'
    await flushPromises()
    expect(seen.at(-1)).toBe(editor)
    view.value = 'preview'
    await flushPromises()
    expect(seen.at(-1)).toBe(previewEditor)
    project.setLessonCode('onStart => { showMessage "current" }')
    await flushPromises()
    const files = sent.filter((message) => message.type === 'files')
    expect(new TextDecoder().decode(files.at(-1)!.files[mainLessonFilePath]!.content)).toContain('current')
    await vi.waitFor(() => expect(document!.getValue()).toContain('current'))
    expect(query.data.value).toBe(editor)
    expect(editor.isDisposed).toBe(false)
    expect(terminate).not.toHaveBeenCalled()

    view.value = 'program'
    await flushPromises()
    expect(seen.at(-1)).toBe(editor)
    expect(editor.getTextDocument(documentId)).toBe(document)

    const nextProject = await createProject()
    nextProject.setLessonCode('onStart => { showMessage "next" }')
    session.value = { project: nextProject, history: new History(nextProject) }
    await flushPromises()
    expect(editor.isDisposed).toBe(true)
    const nextEditor = query.data.value!
    expect(nextEditor.getTextDocument(documentId)?.getValue()).toContain('next')
    expect(terminate).toHaveBeenCalledOnce()
    expect(modelDispose).toHaveBeenCalledOnce()

    wrapper.unmount()
    expect(nextEditor.isDisposed).toBe(true)
    expect(terminate).toHaveBeenCalledTimes(2)
    project.dispose()
    nextProject.dispose()
  })

  it('does not create a language server when loading finishes after the Lesson Editor has left', async () => {
    const project = await createProject()
    let finishLoading!: (monaco: Monaco) => void
    vi.mocked(loadMonaco).mockReturnValue(
      new Promise((resolve) => {
        finishLoading = resolve
      })
    )
    const worker = vi.fn()
    vi.stubGlobal('Worker', worker)
    let query!: ReturnType<typeof useLessonCodeEditor>
    const wrapper = mount(
      defineComponent(() => {
        const history = new History(project)
        query = useLessonCodeEditor(() => ({ project, history }))
        return () => null
      }),
      { global: { plugins: [createI18n({ lang: 'en' })] } }
    )
    wrapper.unmount()
    finishLoading({} as Monaco)
    await flushPromises()
    expect(query.data.value).toBeNull()
    expect(worker).not.toHaveBeenCalled()
    project.dispose()
  })
})
