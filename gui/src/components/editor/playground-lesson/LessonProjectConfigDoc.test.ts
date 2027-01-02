import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'

import { createI18n } from '@/utils/i18n'
import { Cancelled } from '@/utils/exception'
import { FS } from '@/models/common/fs'
import { fromConfig, fromText, type Files } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { UITextInput } from '@/components/ui'
import LessonEditorStateProvider from '../common/lesson/LessonEditorStateProvider.vue'
import { LessonEditorState } from '../common/lesson/editor-state'
import { makeEditing } from '../common/test'
import LessonProjectConfigDoc from './LessonProjectConfigDoc.vue'

const { generateTextResponse, reportError } = vi.hoisted(() => ({
  generateTextResponse: vi.fn(),
  reportError: vi.fn()
}))

vi.mock('@/stores/user', () => ({
  useSignedIn: () => ({ user: { username: 'alice', capabilities: { canManageLessons: false } } })
}))

vi.mock('@/components/copilot/context', () => ({
  useCopilot: () => ({ generateTextResponse })
}))

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useMessage: () => ({ withLoading: (promise: Promise<unknown>) => promise, error: reportError })
}))

enableAutoUnmount(afterEach)

function makeFiles(): Files {
  return {
    'index.json': fromConfig('index.json', {
      project: { type: 'spx', root: 'project' },
      inEditorPath: '/sprites/Lita/code',
      copilotContext: 'Help the learner.'
    }),
    [mainLessonFilePath]: fromText(mainLessonFilePath, 'onStart => {}'),
    'project/assets/index.json': fromConfig('index.json', {})
  }
}

const ButtonStub = defineComponent({
  name: 'UIButton',
  emits: ['click'],
  setup(_, { emit, slots }) {
    return () => h('button', { onClick: () => emit('click') }, slots.default?.())
  }
})

async function mountDoc() {
  const project = new PlaygroundLessonProject(new FS())
  await project.load({
    metadata: { ...project.export().metadata, displayName: 'Move Lita' },
    files: makeFiles()
  })
  const { editing, cloudRecord } = makeEditing({ project })
  editing.init()
  const editor = new LessonEditorState(project, editing, cloudRecord!, () => null)
  onTestFinished(() => {
    editor.dispose()
    project.dispose()
  })
  const shown = ref(true)
  const wrapper = mount(LessonEditorStateProvider, {
    props: { state: editor },
    slots: { default: () => (shown.value ? h(LessonProjectConfigDoc) : null) },
    global: {
      plugins: [createI18n({ lang: 'en' })],
      directives: { radar: {} },
      stubs: { UIButton: ButtonStub }
    }
  })
  const inputs = () => wrapper.findAllComponents(UITextInput)
  async function type(index: number, value: string) {
    inputs()[index].vm.$emit('update:value', value)
    await flushPromises()
  }
  async function generate() {
    await wrapper.find('button').trigger('click')
    await flushPromises()
  }
  async function leave() {
    shown.value = false
    await flushPromises()
  }
  return { project, editing, history: editor.history, inputs, type, generate, leave }
}

/** A request the test answers when it chooses. */
function pending<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

describe('LessonProjectConfigDoc', () => {
  beforeEach(() => {
    generateTextResponse.mockReset()
    reportError.mockClear()
  })

  it('records typing in each setting as one step per setting', async () => {
    const { project, history, type } = await mountDoc()

    await type(0, '/sprites/Lita')
    await type(0, '/sprites/Lita/costumes')
    await type(1, 'Help the learner find stepTo.')

    expect(project.config).toMatchObject({
      inEditorPath: '/sprites/Lita/costumes',
      copilotContext: 'Help the learner find stepTo.'
    })
    await history.undo()
    expect(project.config?.copilotContext).toBe('Help the learner.')
    await history.undo()
    expect(project.config?.inEditorPath).toBe('/sprites/Lita/code')
    expect(history.getUndoAction()).toBeNull()
  })

  it('lets a lesson owner without lesson management permission generate and undo context from unsaved work', async () => {
    const { project, history, generate } = await mountDoc()
    project.setLessonCode('onStart => { completeWith "Well done" }')
    generateTextResponse.mockResolvedValue('  Generated.\n')

    await generate()

    expect(generateTextResponse).toHaveBeenCalledWith(expect.stringContaining('Move Lita'), expect.any(AbortSignal))
    expect(generateTextResponse.mock.calls[0][0]).toContain('Well done')
    expect(project.config?.copilotContext).toBe('Generated.')
    expect(history.getUndoAction()?.name.en).toBe('Generate Copilot context')
    await history.undo()
    expect(project.config?.copilotContext).toBe('Help the learner.')
  })

  it('locks the settings from reading the working copy until generation finishes', async () => {
    const { editing, history, inputs, generate } = await mountDoc()
    const maintenance = pending<void>()
    editing.registerUpdater({ update() {}, flush: () => maintenance.promise })
    const lock = pending<void>()
    const edit = history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => lock.promise)
    const answer = pending<string>()
    generateTextResponse.mockReturnValue(answer.promise)

    await generate()
    expect(inputs().map((input) => input.props('disabled'))).toEqual([true, true])

    lock.resolve()
    await edit
    await flushPromises()
    expect(generateTextResponse).not.toHaveBeenCalled()
    maintenance.resolve()
    await flushPromises()
    expect(generateTextResponse).toHaveBeenCalledOnce()
    expect(inputs().map((input) => input.props('disabled'))).toEqual([true, true])

    answer.resolve('Generated.')
    await flushPromises()
    expect(inputs().map((input) => input.props('disabled'))).toEqual([false, false])
  })

  it('does not overwrite a context that changed while generating', async () => {
    const { project, history, generate } = await mountDoc()
    const answer = pending<string>()
    generateTextResponse.mockReturnValue(answer.promise)

    await generate()
    // Changed by another path while the inputs are locked, an undo say.
    project.setConfig({ copilotContext: 'Changed meanwhile.' })
    answer.resolve('Generated.')
    await flushPromises()

    expect(project.config?.copilotContext).toBe('Changed meanwhile.')
    expect(reportError).toHaveBeenCalledWith(expect.stringContaining('changed while generating'))
    expect(history.getUndoAction()).toBeNull()
  })

  it('preserves the current instructions when Copilot returns only whitespace', async () => {
    const { project, history, generate } = await mountDoc()
    generateTextResponse.mockResolvedValue(' \n ')

    await generate()

    expect(project.config.copilotContext).toBe('Help the learner.')
    expect(history.getUndoAction()).toBeNull()
    expect(reportError).toHaveBeenCalledWith(expect.stringContaining('Copilot returned no text'))
  })

  it('unlocks the editor and keeps the draft if generation stalls', async () => {
    const { project, inputs, generate } = await mountDoc()
    generateTextResponse.mockReturnValue(pending<string>().promise)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await generate()
      await vi.advanceTimersByTimeAsync(150 * 1000)
      expect(generateTextResponse.mock.calls[0][1].aborted).toBe(true)
      expect(inputs()[1].props('disabled')).toBe(false)
      expect(project.config.copilotContext).toBe('Help the learner.')
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops the request when the document is left while generating', async () => {
    const { project, history, generate, leave } = await mountDoc()
    const answer = pending<string>()
    generateTextResponse.mockReturnValue(answer.promise)

    await generate()
    await leave()
    const signal = generateTextResponse.mock.calls[0][1] as AbortSignal
    expect(signal.aborted).toBe(true)
    expect(signal.reason).toBeInstanceOf(Cancelled)
    answer.resolve('Generated.')
    await flushPromises()

    expect(project.config?.copilotContext).toBe('Help the learner.')
    expect(history.getUndoAction()).toBeNull()
    // Leaving is not a failure to report.
    expect(reportError).not.toHaveBeenCalled()
  })
})
