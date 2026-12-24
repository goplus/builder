import { defineComponent, h, markRaw, onUnmounted } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import {
  setupPageTests,
  mountPages,
  makeFeedback,
  makeProject,
  signIn,
  askCopilot,
  findCopilotButton
} from '@/apps/xbuilder/pages/test'
import { getProject, ProjectType } from '@/apis/project'
import * as copilotApis from '@/apis/copilot'
import * as feedbackApis from '@/apis/feedback'
import { Sprite } from '@/models/game/sprite'
import CopilotInput from '@/components/copilot/CopilotInput.vue'
import EditorStateProvider, {
  useEditorState,
  type IEditorState
} from '@/components/editor/common/EditorStateProvider.vue'
import GameEditorStateProvider, { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import CodeEditorProvider from '@/components/editor/game/spx-code-editor/CodeEditorProvider.vue'
import { getTextDocumentId } from '@/components/xgo-code-editor'
import { EditMode, GameEditorState } from '@/components/editor/game/editor-state'
import { saveProjectSnapshot } from '@/components/feedback/project-snapshot'

vi.mock('@/components/feedback/project-snapshot', { spy: true })

it('remounts consumers only when the editor state instance changes', async () => {
  const first = markRaw(Object.create(GameEditorState.prototype) as GameEditorState)
  const second = markRaw(Object.create(GameEditorState.prototype) as GameEditorState)
  const setup = vi.fn()
  const dispose = vi.fn()
  const Consumer = defineComponent({
    setup() {
      const state = useEditorState()
      expect(useGameEditorState()).toBe(state)
      setup(state)
      onUnmounted(dispose)
      return () => null
    }
  })
  const wrapper = mount(GameEditorStateProvider, { props: { state: first }, slots: { default: () => h(Consumer) } })
  await wrapper.setProps({ state: first })
  expect(setup).toHaveBeenCalledTimes(1)
  expect(setup.mock.calls[0][0]).toBe(first)
  await wrapper.setProps({ state: second })
  expect(dispose).toHaveBeenCalledTimes(1)
  expect(setup).toHaveBeenCalledTimes(2)
  expect(setup.mock.calls[1][0]).toBe(second)
  wrapper.unmount()
})

async function fillFeedbackForm(wrapper: VueWrapper) {
  await vi.waitFor(() => expect(wrapper.find('[aria-label="Profile menu"]').exists()).toBe(true))
  await wrapper.get('[aria-label="Profile menu"]').trigger('click')
  await vi.waitFor(() =>
    expect(wrapper.findAll('.ui-menu-item').some((item) => item.text() === 'Send feedback...')).toBe(true)
  )
  await wrapper
    .findAll('.ui-menu-item')
    .find((item) => item.text() === 'Send feedback...')!
    .trigger('click')
  await vi.waitFor(() => expect(wrapper.find('[aria-label="Feedback modal"]').exists()).toBe(true))
  const modal = wrapper.get('[aria-label="Feedback modal"]')
  await modal.get('[aria-label="Feedback title input"] input').setValue(' Sprite stops moving ')
  await modal.get('[aria-label="Feedback description input"] textarea').setValue('It no longer moves.')
  return modal
}

async function sendFeedback(wrapper: VueWrapper) {
  const modal = await fillFeedbackForm(wrapper)
  await modal.get('form').trigger('submit')
  await vi.waitFor(() => expect(feedbackApis.createFeedback).toHaveBeenCalledTimes(1))
  await vi.waitFor(() => expect(wrapper.find('[aria-label="Feedback modal"]').exists()).toBe(false))
  return vi.mocked(feedbackApis.createFeedback).mock.calls[0][0]
}

const data = (text: string) => 'data:text/plain,' + encodeURIComponent(text)
const config = { project: { type: 'spx', root: 'practice' }, inEditorPath: '', copilotContext: '' }
const original = 'println "original"\n'
const replacement = 'println "replacement"\n'
const edited = 'println "edited"\n'
async function openCard(prefix = '') {
  vi.mocked(getProject).mockImplementation(async (owner, name) => ({
    ...makeProject(name),
    owner,
    files: { 'main.spx': data(name === 'A' ? original : edited) }
  }))
  vi.mocked(copilotApis.generateCopilotMessage).mockImplementation(async function* () {
    yield {
      type: 'text_delta',
      data: {
        text: prefix + '<code-change file="main.spx" line="1" remove-line-count="1">\n' + replacement + '</code-change>'
      }
    }
    yield { type: 'done', data: { finishReason: 'stop' } }
  })
  const { wrapper, router } = await mountPages('/editor/alice/A/stage/code')
  const get = () => wrapper.getComponent(GameEditorStateProvider).props('state')
  const button = () => findCopilotButton(wrapper, 'Apply')
  await vi.waitFor(() => expect(get().project.stage.code).toBe(original), { timeout: 4000 })
  await askCopilot(wrapper, 'Please modify the first line')
  await vi.waitFor(() => expect(button()).toBeDefined(), { timeout: 4000 })
  return { wrapper, router, get, button }
}

describe('Editor bindings', () => {
  setupPageTests()

  it.each([
    [ProjectType.GuidedLesson, ''],
    [ProjectType.PlaygroundLesson, ''],
    [ProjectType.PlaygroundLesson, '/program'],
    [ProjectType.PlaygroundLesson, '/project/stage/code']
  ] as const)('omits editor state from Feedback in %s view %s', async (type, suffix) => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type,
      files:
        type === ProjectType.GuidedLesson
          ? {
              'index.json': data(JSON.stringify({ entrypoint: '/' })),
              'prompt.md': data('Hi')
            }
          : {
              'index.json': data(JSON.stringify(config)),
              'main_lesson.gox': data('onStart => {}'),
              'practice/assets/index.json': data('{}'),
              'practice/main.spx': data(original)
            }
    })
    vi.mocked(feedbackApis.createFeedback).mockImplementation(async (params) => makeFeedback(params))
    const { wrapper } = await mountPages('/editor/alice/lesson' + suffix)
    const selector =
      type === ProjectType.GuidedLesson ? '[aria-label="Entrypoint input"]' : '[aria-label="Lesson editor"]'
    await vi.waitFor(() => expect(wrapper.find(selector).exists()).toBe(true), {
      timeout: 4000
    })
    const embedded = suffix.startsWith('/project')
    if (embedded)
      await vi.waitFor(() =>
        expect(wrapper.getComponent(GameEditorStateProvider).props('state').project.stage.code).toBe(original)
      )
    const { context } = await sendFeedback(wrapper)
    expect(context?.page).toBeDefined()
    expect(context?.project).toBeUndefined()
    expect(context?.projectSnapshotUrl).toBeUndefined()
    expect(context?.diagnostics).toBeUndefined()
    expect(context?.runtimeOutputs).toBeUndefined()
    expect(saveProjectSnapshot).not.toHaveBeenCalled()
  })
  it('routes code links and block insertion to the attached editor UI', async () => {
    const { wrapper } = await openCard(
      '<code-link file="main.spx" position="1,2">jump</code-link>\n\n~~~go\nmove 10\n~~~\n\n'
    )
    const editor = wrapper.getComponent(CodeEditorProvider).vm.initQuery.data.value!
    const open = vi.fn()
    const insert = vi.fn()
    editor.attachUI({
      open,
      insertBlockText: insert,
      insertInlineText: vi.fn(),
      executeCommand: vi.fn(),
      registerCommand: vi.fn(),
      dispose: vi.fn(),
      activeTextDocument: null,
      cursorPosition: null,
      selection: null
    })
    await wrapper
      .findAll('.copilot-panel a')
      .find((a) => a.text() === 'jump')!
      .trigger('click')
    expect(open).toHaveBeenCalledWith(getTextDocumentId('main.spx'), { line: 1, column: 2 })
    await findCopilotButton(wrapper, 'Insert')!.trigger('click')
    await vi.waitFor(() => expect(insert).toHaveBeenCalledWith(expect.stringContaining('move 10')))
  })

  it('applies a live card using the editor history', async () => {
    const { get, button } = await openCard()
    await button()!.trigger('click')
    await vi.waitFor(() => expect(get().project.stage.code).toBe(replacement))
    await get().history.undo()
    expect(get().project.stage.code).toBe(original)
  })

  it('resolves a restored suggestion against the current editor', async () => {
    const { wrapper, get, button } = await openCard()
    const copilot = wrapper.getComponent(CopilotInput).props('copilot')
    const session = copilot.exportCurrentSession()!
    copilot.endCurrentSession()
    await flushPromises()
    copilot.restoreSession(JSON.parse(JSON.stringify(session)))
    await vi.waitFor(() => expect(wrapper.text()).toContain('replacement'))
    await button()!.trigger('click')
    await vi.waitFor(() => expect(get().project.stage.code).toBe(replacement))
  })

  it.each(['A', 'B'])('renders the card against the active document after leaving A then opening %s', async (name) => {
    const { wrapper, router, get, button } = await openCard()
    const first = get()
    await router.push('/explore')
    await vi.waitFor(() => expect(first.isDisposed).toBe(true))
    expect(first.editing.isDisposed).toBe(true)
    await router.push('/editor/alice/' + name + '/stage/code')
    await vi.waitFor(() => expect(get().project.name).toBe(name))
    const second = get()
    expect(second).not.toBe(first)
    expect(second.project.stage.code).toBe(name === 'A' ? original : edited)
    await vi.waitFor(() => expect(wrapper.text()).toContain('replacement'))
    await vi.waitFor(() => expect(button()).toBeDefined())
    await button()!.trigger('click')
    await vi.waitFor(() => expect(second.project.stage.code).toBe(replacement))
    expect(first.project.stage.code).toBe(original)
    await second.history.undo()
    expect(second.project.stage.code).toBe(name === 'A' ? original : edited)
  })

  it('keeps unrelated edits outside the suggested replacement', async () => {
    const { wrapper, get, button } = await openCard()
    const editor = wrapper.getComponent(CodeEditorProvider).vm.initQuery.data.value!
    editor.getTextDocument(getTextDocumentId('main.spx'))!.setValue(original + edited)
    await button()!.trigger('click')
    await vi.waitFor(() => expect(get().project.stage.code).toBe(replacement + edited))
  })

  it('rejects source changes after the click but before the history lock is acquired', async () => {
    const { wrapper, get, button } = await openCard()
    const editor = wrapper.getComponent(CodeEditorProvider).vm.initQuery.data.value!
    const doc = editor.getTextDocument(getTextDocumentId('main.spx'))!
    const state = get()
    const unlock = await state.project.mutex.lock()
    try {
      await button()!.trigger('click')
      doc.setValue(edited)
      expect(state.project.stage.code).toBe(edited)
    } finally {
      unlock()
    }
    await state.project.mutex.runExclusive(() => {})
    expect(state.history.getUndoAction()).toBeNull()
    expect(state.project.stage.code).toBe(edited)
  })
  it('disables an existing card in read-only mode', async () => {
    const { wrapper, get, button } = await openCard()
    const state = get()
    const sprite = new Sprite('Bird')
    state.project.addSprite(sprite)
    state.selectSprite(sprite.id)
    state.selectEditMode(EditMode.Simple)
    state.runtime.setRunning({ mode: 'debug', initializing: true })
    await vi.waitFor(() => expect(state.codeReadOnly).toBe(true))
    await vi.waitFor(() =>
      expect(wrapper.find('[aria-label="Simple code editor"] .copilot-trigger').exists()).toBe(true)
    )
    await wrapper.get('[aria-label="Simple code editor"] .copilot-trigger').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('replacement'))
    expect(button()).toBeUndefined()
  })
})

describe('switching while work is in flight', () => {
  setupPageTests()
  it('cancels pending tool calls when leaving their project', async () => {
    vi.mocked(getProject).mockImplementation(async (owner, name) => ({
      ...makeProject(name),
      owner,
      files: { 'main.spx': data(name === 'A' ? original : edited) }
    }))
    let start!: () => void
    let proceed!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    const resumed = new Promise<void>((resolve) => {
      proceed = resolve
    })
    let roundTrip = 0
    const generate = vi.mocked(copilotApis.generateCopilotMessage)
    generate.mockImplementation(async function* (messages, options) {
      if (roundTrip++ === 0) {
        start()
        await resumed
        options?.signal?.throwIfAborted()
        yield {
          type: 'tool_call_delta',
          data: { index: 0, id: 'check', function: { name: 'get_project_code', arguments: '{"file":"main.spx"}' } }
        }
        yield { type: 'done', data: { finishReason: 'tool_calls' } }
      } else {
        yield { type: 'text_delta', data: { text: 'Done' } }
        yield { type: 'done', data: { finishReason: 'stop' } }
      }
    })
    const { wrapper, router } = await mountPages('/editor/alice/A/stage/code')
    const get = () => wrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() => expect(get().project.stage.code).toBe(original), { timeout: 4000 })
    await askCopilot(wrapper, 'Read line one')
    await started
    const a = get()
    await router.push('/editor/alice/B/stage/code')
    await vi.waitFor(() => expect(get().project.stage.code).toBe(edited))
    expect(a.isDisposed).toBe(true)
    proceed()
    await flushPromises()
    expect(generate.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(generate).toHaveBeenCalledTimes(1)
  })

  it.each(['/editor/alice/B/stage/code', '/explore'])('closes Feedback when navigating to %s', async (path) => {
    await signIn()
    vi.mocked(feedbackApis.createFeedback).mockImplementation(async (params) => makeFeedback(params))
    vi.mocked(saveProjectSnapshot).mockResolvedValue('kodo://test/files/project-snapshot.json')
    const { wrapper, router } = await mountPages('/editor/alice/A/stage/code')
    const get = () => wrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() => expect(get().project.name).toBe('A'), { timeout: 4000 })
    await fillFeedbackForm(wrapper)
    const first = get()
    await router.push(path)
    await vi.waitFor(() => expect(first.isDisposed).toBe(true))
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Feedback modal"]').exists()).toBe(false))
    expect(feedbackApis.createFeedback).not.toHaveBeenCalled()
  })

  it('Project → Program → Project keeps state and history, but disposes and replaces the game code editor', async () => {
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.PlaygroundLesson,
      files: {
        'index.json': data(JSON.stringify(config)),
        'main_lesson.gox': data('onStart => {}'),
        'practice/assets/index.json': data('{}'),
        'practice/main.spx': data(original)
      }
    })
    const { wrapper, router } = await mountPages('/editor/alice/lesson/project/stage/code')
    const get = () => wrapper.getComponent(GameEditorStateProvider).props('state')
    const editor = () => wrapper.getComponent(CodeEditorProvider).vm.initQuery.data.value!
    await vi.waitFor(() => expect(editor()?.history).toBe(get().history), { timeout: 4000 })
    const a = get(),
      originalEditor = editor()
    await router.push('/editor/alice/lesson/program')
    await vi.waitFor(() => expect(originalEditor.isDisposed).toBe(true))
    expect(a.isDisposed).toBe(false)
    await router.push('/editor/alice/lesson/project/stage/code')
    await vi.waitFor(() => expect(editor()?.history).toBe(a.history))
    expect(get()).toBe(a)
    expect(editor()).not.toBe(originalEditor)
  })
})

it('does not read past an inner non-game editor', () => {
  const outer = markRaw(Object.create(GameEditorState.prototype) as GameEditorState)
  const inner = markRaw({} as IEditorState)
  const Probe = defineComponent({
    setup() {
      expect(useEditorState()).toBe(inner)
      expect(() => useGameEditorState()).toThrow('Expected Game editor state')
      return () => null
    }
  })
  const wrapper = mount(GameEditorStateProvider, {
    props: { state: outer },
    slots: { default: () => h(EditorStateProvider, { state: inner }, () => h(Probe)) }
  })
  wrapper.unmount()
})
