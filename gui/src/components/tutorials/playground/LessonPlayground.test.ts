import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, shallowReactive, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import saveAs from 'file-saver'

import Mutex from '@/utils/mutex'
import { FS } from '@/models/common/fs'
import { History } from '@/components/editor/common/history'
import { toText } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { Disposable } from '@/utils/disposable'
import { DefaultException } from '@/utils/exception/base'
import { ActionException } from '@/utils/exception'
import { useRegisterLoading } from '@/utils/readiness'
import type { Progress } from '@/utils/progress'
import { useQueryV2, type QueryRet } from '@/utils/query'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { Copilot } from '@/components/copilot/copilot'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import { InMemorySkillRegistry } from '@/components/copilot/skills/registry'
import { GameEditorState } from '@/components/editor/game/editor-state'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import { provideFeedback, useFeedbackContextCollector } from '@/components/feedback'
import type { PlaygroundLessonProgramOptions } from './program'
import type { PlaygroundLessonSessionOptions } from './session'
import LessonPlayground from './LessonPlayground.vue'

const mocks = vi.hoisted(() => ({
  copilot: null as Copilot | null,
  sessions: [] as any[],
  editors: [] as any[],
  loadMonaco: vi.fn().mockResolvedValue({})
}))
vi.mock('file-saver', () => ({ default: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ currentRoute: ref({ params: {}, query: {} }), push: vi.fn() }) }))
vi.mock('@/utils/i18n', () => ({ useI18n: () => ({ lang: ref('en'), t: (message: { en: string }) => message.en }) }))
vi.mock('@/utils/user', () => ({ useEnsureSignedIn: () => vi.fn() }))
vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: unknown) => ({ fn })
}))
vi.mock('@/apps/xbuilder/router', () => ({ getOwnProjectEditorRoute: vi.fn() }))
vi.mock('@/components/copilot/context', () => ({
  useCopilot: () => mocks.copilot ?? { startSession: vi.fn().mockResolvedValue(undefined), endCurrentSession: vi.fn() }
}))
vi.mock('@/components/copilot/CopilotChat.vue', () => ({ default: { template: '<div class="chat" />' } }))
vi.mock('@/components/copilot/CopilotTrigger.vue', () => ({ default: { template: '<button>Copilot</button>' } }))
vi.mock('@/utils/radar', () => ({ useRadar: () => ({ select: vi.fn() }) }))
vi.mock('@/utils/spotlight', () => ({ useSpotlight: () => ({ reveal: vi.fn() }) }))
vi.mock('@/components/project/game', () => ({ useSaveProjectAs: () => vi.fn(), usePublishProject: () => vi.fn() }))
vi.mock('@/components/editor/game/GameEditorStateProvider.vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/editor/game/GameEditorStateProvider.vue')>()),
  useCreateGameEditorState: () => (project: GameEditorState['project']) => {
    const mutex = new Mutex()
    const history = new History(project, mutex)
    const lifetime = new Disposable()
    const state = shallowReactive({
      history,
      project,
      cloudRecord: null,
      exportProject: () => mutex.runExclusive(() => project.export()),
      runtime: { outputSnapshot: [] },
      editing: shallowReactive({
        disposeOnSignal: vi.fn(),
        dirty: false,
        mutex,
        history,
        init: vi.fn(),
        resetDirty() {
          this.dirty = false
        }
      }),
      publishRequested: false,
      apiWhitelist: null as string[] | null,
      setAPIWhitelist(apis: string[] | null) {
        this.apiWhitelist = apis
      },
      rulerEnabled: false,
      setRulerEnabled(enabled: boolean) {
        this.rulerEnabled = enabled
      },
      getSignal: () => lifetime.getSignal(),
      disposeOnSignal: (signal: AbortSignal) => lifetime.disposeOnSignal(signal),
      syncWithRouter: vi.fn()
    })
    return Object.setPrototypeOf(state, GameEditorState.prototype)
  }
}))
vi.mock('@/components/navbar/NavbarWrapper.vue', () => ({ default: { template: '<nav />' } }))
vi.mock('@/components/editor/game/navbar/EditorNavbar.vue', () => ({
  default: defineComponent({
    name: 'EditorNavbar',
    setup:
      (_, { slots }) =>
      () =>
        h('nav', slots['project-menu']?.())
  })
}))
vi.mock('./LessonPlaygroundMessageModal.vue', () => ({ default: {} }))
vi.mock('./LessonPlaygroundVideoModal.vue', () => ({ default: {} }))
vi.mock('@/components/ui', () => ({
  UIDetailedLoading: defineComponent({
    props: { percentage: { type: Number, required: true } },
    setup:
      (props, { slots }) =>
      () =>
        h('div', { class: 'detailed-loading', 'data-percentage': props.percentage }, slots.default?.())
  }),
  UIError: defineComponent({
    props: { retry: { type: Function, default: null } },
    setup: (props) => () => h('button', { onClick: props.retry }, 'Retry')
  }),
  UIIcon: {},
  UIMenuGroup: { template: '<div><slot /></div>' },
  UIMenuItem: { template: '<div class="menu-item"><slot /></div>' },
  useMessage: () => ({ withLoading: (work: Promise<unknown>) => work }),
  useModal: () => vi.fn()
}))
vi.mock('@/components/editor/game/spx-code-editor', () => ({
  usePrefetchMonaco: vi.fn(),
  CodeEditorProvider: defineComponent({
    setup(_, { slots, expose }) {
      const editorState = useGameEditorState()
      const ready = ref(false)
      useRegisterLoading(() => !ready.value)
      const initQuery = useQueryV2({
        queryFn: async ({ reporter, signal }) => {
          reporter.startAutoReport(1000, { signal })
          await mocks.loadMonaco()
          signal.throwIfAborted()
          mocks.editors.push(ready)
          return { formatWorkspace: vi.fn(), diagnosticWorkspace: vi.fn().mockResolvedValue({ items: [] }) }
        }
      })
      expose({ initQuery })
      return () =>
        initQuery.data.value == null
          ? null
          : h('div', [h('p', { class: 'apis' }, JSON.stringify(editorState.apiWhitelist)), slots.default?.()])
    }
  })
}))
vi.mock('@/components/editor/game/GameEditorView.vue', () => ({
  default: defineComponent({
    setup() {
      const editorState = useGameEditorState()
      return () =>
        h('div', { class: 'editor' }, mocks.copilot == null ? `Ruler: ${editorState.rulerEnabled}` : h(DockedCopilotUI))
    }
  })
}))
vi.mock('./program', () => ({
  PlaygroundLessonProgram: class extends Disposable {
    started = false
    constructor(readonly options: PlaygroundLessonProgramOptions) {
      super()
    }
    async start() {
      try {
        await this.options.waitForHostReady(this.getSignal())
        this.started = true
      } catch {
        // Disposal cancels the test program's pending Host handshake.
      }
    }
    complete() {
      this.dispose()
      this.options.onCompleted({ feedback: null })
    }
    fail() {
      this.dispose()
      this.options.onFailed(new DefaultException({ en: 'Startup failed', zh: '启动失败' }))
    }
  }
}))
vi.mock('./session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./session')>()
  return {
    PlaygroundLessonSession: class extends actual.PlaygroundLessonSession {
      constructor(options: PlaygroundLessonSessionOptions) {
        super(options)
        mocks.sessions.push(this)
      }
    }
  }
})

const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  mocks.copilot?.dispose()
  mocks.copilot = null
  vi.useRealTimers()
})
beforeEach(() => {
  mocks.sessions.length = 0
  mocks.editors.length = 0
  mocks.loadMonaco.mockReset().mockResolvedValue({})
})

function makeLessonProject(displayName = 'Lesson') {
  const project = new PlaygroundLessonProject(new FS())
  project.setDisplayName(displayName)
  return project
}

function createProjectQueryRet(
  project: PlaygroundLessonProject | null = makeLessonProject()
): QueryRet<PlaygroundLessonProject> {
  return {
    data: shallowRef(project),
    isLoading: ref(project == null),
    error: shallowRef(null),
    progress: shallowRef<Progress>({ percentage: project == null ? 0 : 1, timeLeft: null, desc: null }),
    refetch: vi.fn()
  }
}

function mountPlayground(queryRet = createProjectQueryRet()) {
  const wrapper = mount(LessonPlayground, {
    props: { projectQueryRet: queryRet, router: { currentPath: ref([]), push: vi.fn() } },
    global: { mocks: { $t: (message: { en: string }) => message.en }, directives: { radar: {} } }
  })
  wrappers.push(wrapper)
  return wrapper
}

it('collects feedback from the running game and unregisters on exit', async () => {
  const lesson = makeLessonProject()
  const projectQueryRet = createProjectQueryRet(lesson)
  const router = { currentPath: ref([]), push: vi.fn() }
  let collector!: ReturnType<typeof useFeedbackContextCollector>
  const Probe = defineComponent({
    setup() {
      collector = useFeedbackContextCollector()
      return () => null
    }
  })
  const wrapper = mount(
    defineComponent({
      setup() {
        provideFeedback()
        return () => [h(Probe), h(LessonPlayground, { projectQueryRet, router })]
      }
    }),
    { global: { mocks: { $t: (message: { en: string }) => message.en }, directives: { radar: {} } } }
  )
  const initialCollector = collector?.value
  expect(await initialCollector?.collect()).toBeNull()
  await flushPromises()
  expect(collector?.value).toBe(initialCollector)
  const session = mocks.sessions[0]
  lesson.project.setDisplayName('My game')
  session.editorState.runtime.outputSnapshot = [{ id: 1, kind: 'log', time: 0, message: 'Running' }]
  const context = await collector?.value?.collect()
  expect(context?.project?.displayName).toBe('My game')
  expect(context?.files).toEqual(lesson.project.export().files)
  expect(context?.runtimeOutputs).toMatchObject([{ message: 'Running' }])
  expect(session.codeEditor.diagnosticWorkspace).toHaveBeenCalledOnce()
  wrapper.unmount()
  expect(collector?.value).toBeNull()
})

describe('Playground Copilot on lesson exit', () => {
  it.each([
    { expanded: false, completed: false, globalActive: false },
    { expanded: true, completed: false, globalActive: false },
    { expanded: true, completed: true, globalActive: false },
    { expanded: true, completed: true, globalActive: true }
  ])(
    'restores global UI after leaving $expanded / $completed / $globalActive',
    async ({ expanded, completed, globalActive }) => {
      const copilot = new Copilot(new InMemorySkillRegistry())
      mocks.copilot = copilot
      if (globalActive) copilot.open()
      else copilot.close()
      const wrapper = mountPlayground()
      await flushPromises()
      mocks.editors[0].value = true
      await flushPromises()
      expect(copilot.globalUIEnabled).toBe(false)
      expect(copilot.active).toBe(false)
      if (expanded) await wrapper.findComponent(DockedCopilotUI).find('button').trigger('click')
      expect(wrapper.find('.chat').exists()).toBe(expanded)
      if (completed) {
        mocks.sessions[0].program.complete()
        await flushPromises()
        expect(wrapper.emitted('lessonCompleted')).toHaveLength(1)
        expect(copilot.active).toBe(expanded)
      }
      wrapper.unmount()
      expect(copilot.currentSession).toBe(null)
      expect(copilot.globalUIEnabled).toBe(true)
      expect(copilot.active).toBe(globalActive)
      copilot.close()
    }
  )
})

describe('Playground project menu', () => {
  it('waits for the current edit and downloads just the learner game', async () => {
    const lesson = makeLessonProject()
    lesson.setLessonCode('onStart => {}')
    const game = lesson.project
    const wrapper = mountPlayground(createProjectQueryRet(lesson))
    await flushPromises()
    const items = wrapper.findAll('nav .menu-item')
    expect(items.map((item) => item.text())).toEqual(['Save as my project...', 'Export project file'])

    const history: History = mocks.sessions[0].editorState.history
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const edit = history.doAction({ name: { en: 'Edit game', zh: '编辑游戏' } }, async () => {
      game.setDisplayName('Exercise')
      await pending
      game.stage.setCode('println "ready"')
    })
    await items[1].trigger('click')
    await flushPromises()
    expect(saveAs).not.toHaveBeenCalled()
    finish()
    await edit
    await vi.waitFor(() => expect(saveAs).toHaveBeenCalledWith(expect.any(File), expect.stringMatching(/\.xbp$/)))
    const [file] = vi.mocked(saveAs).mock.calls[0]
    const { metadata, files } = await xbpHelpers.load(file as File)
    expect(metadata).toMatchObject({ type: game.type, displayName: 'Exercise' })
    expect(await toText(files['main.spx']!)).toBe('println "ready"')
    expect(files['main_lesson.gox']).toBeUndefined()
    lesson.dispose()
  })
})

describe('Playground startup rendering', () => {
  it('keeps the same loading UI from project loading through startup with continuous progress', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const queryRet = createProjectQueryRet(null)
    const wrapper = mountPlayground(queryRet)
    await flushPromises()
    const loader = wrapper.find('[role="status"] .detailed-loading').element
    queryRet.progress.value = { percentage: 0.5, timeLeft: null, desc: null }
    await nextTick()
    const before = Number(wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage'))
    expect(before).toBeGreaterThan(0)
    queryRet.data.value = makeLessonProject()
    queryRet.progress.value = { percentage: 1, timeLeft: null, desc: null }
    queryRet.isLoading.value = false
    await flushPromises()
    expect(wrapper.find('[role="status"] .detailed-loading').element).toBe(loader)
    expect(
      Number(wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage'))
    ).toBeGreaterThanOrEqual(before)
    expect(mocks.sessions).toHaveLength(1)
    mocks.editors[0].value = true
    await flushPromises()
    const startup = Number(wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage'))
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(Number(wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage'))).toBeGreaterThan(
      startup
    )
    expect(wrapper.find('[role="status"] .detailed-loading').element).toBe(loader)
    await mocks.sessions[0].program.options.onStarted(mocks.sessions[0].program.getSignal())
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('shows project-loading errors in the main cover and retries the project query', async () => {
    const queryRet = createProjectQueryRet(null)
    const wrapper = mountPlayground(queryRet)
    await flushPromises()
    queryRet.error.value = new ActionException(new Error('Project unavailable'), {
      en: 'Failed to load lesson',
      zh: '加载课程失败'
    })
    queryRet.isLoading.value = false
    await flushPromises()
    expect(wrapper.find('[role="alert"] button').exists()).toBe(true)
    expect(wrapper.find('header nav').exists()).toBe(true)
    expect(mocks.sessions).toHaveLength(0)
    queryRet.refetch = vi.fn(() => {
      queryRet.error.value = null
      queryRet.isLoading.value = true
    })
    await wrapper.find('[role="alert"] button').trigger('click')
    expect(queryRet.refetch).toHaveBeenCalledOnce()
    queryRet.data.value = makeLessonProject()
    queryRet.progress.value = { percentage: 1, timeLeft: null, desc: null }
    queryRet.isLoading.value = false
    await flushPromises()
    expect(mocks.sessions).toHaveLength(1)
    expect(wrapper.find('[role="status"] .detailed-loading').exists()).toBe(true)
  })

  it('advances progress during Monaco loading and continues until Session startup is acknowledged', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    let loaded!: (monaco: object) => void
    mocks.loadMonaco.mockImplementationOnce(() => new Promise((resolve) => (loaded = resolve)))
    const wrapper = mountPlayground()
    await flushPromises()
    vi.advanceTimersByTime(500)
    await nextTick()
    const progressDuringLoad = Number(wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage'))
    expect(progressDuringLoad).toBeGreaterThan(0)
    expect(progressDuringLoad).toBeLessThan(1)

    loaded({})
    await flushPromises()
    mocks.editors[0].value = true
    await flushPromises()
    const progressDuringStartup = Number(
      wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage')
    )
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(Number(wrapper.find('[role="status"] .detailed-loading').attributes('data-percentage'))).toBeGreaterThan(
      progressDuringStartup
    )
    expect(mocks.sessions[0].starting).toBe(true)

    await mocks.sessions[0].program.options.onStarted(mocks.sessions[0].program.getSignal())
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('renders the Navbar before Session and Monaco are available and covers only the main content', async () => {
    let loaded!: (monaco: object) => void
    mocks.loadMonaco.mockImplementationOnce(() => new Promise((resolve) => (loaded = resolve)))
    const wrapper = mountPlayground()
    expect(wrapper.findComponent({ name: 'EditorNavbar' }).exists()).toBe(false)
    expect(wrapper.find('header nav').exists()).toBe(true)
    expect(wrapper.find('header').attributes('inert')).toBeUndefined()
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    await flushPromises()
    expect(wrapper.find('.editor').exists()).toBe(false)
    expect(wrapper.find('header nav').exists()).toBe(true)
    loaded({})
    await flushPromises()
    expect(wrapper.find('.editor').exists()).toBe(true)
  })

  it('mounts the editor under a cover and waits for real UI readiness before Start', async () => {
    const wrapper = mountPlayground()
    await flushPromises()
    const session = mocks.sessions[0]
    expect(wrapper.find('.editor').exists()).toBe(true)
    expect(wrapper.findAll('[role="status"] .detailed-loading')).toHaveLength(1)
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(session.program.started).toBe(false)

    mocks.editors[0].value = true
    await flushPromises()
    expect(session.program.started).toBe(true)
    expect(wrapper.find('[role="status"]').exists()).toBe(true)

    session.editorState.setAPIWhitelist(['stepTo'])
    session.editorState.setRulerEnabled(true)
    // A registered UI prerequisite can become pending before startup is acknowledged.
    mocks.editors[0].value = false
    const uncovered = session.program.options.onStarted(session.program.getSignal())
    await flushPromises()
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    mocks.editors[0].value = true
    await uncovered
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('.apis').text()).toBe('["stepTo"]')
    expect(wrapper.find('.editor').text()).toBe('Ruler: true')
  })

  it('keeps initial configuration covered when the lesson completes during onStart', async () => {
    const wrapper = mountPlayground()
    await flushPromises()
    const session = mocks.sessions[0]
    mocks.editors[0].value = true
    await flushPromises()
    session.editorState.setAPIWhitelist(['stepTo'])
    mocks.editors[0].value = false
    session.program.complete()
    await flushPromises()
    expect(wrapper.emitted('lessonCompleted')).toEqual([[{ feedback: null }]])
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    mocks.editors[0].value = true
    await flushPromises()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('.apis').text()).toBe('["stepTo"]')
  })

  it('retries with a covered fresh editor and cancels the previous startup acknowledgment', async () => {
    const wrapper = mountPlayground()
    await flushPromises()
    const previous = mocks.sessions[0]
    mocks.editors[0].value = true
    await flushPromises()
    mocks.editors[0].value = false
    const pending = previous.program.options.onStarted(previous.program.getSignal())
    const cancelled = expect(pending).rejects.toThrow('cancelled')
    previous.program.fail()
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('[role="alert"] button').exists()).toBe(true)
    expect(wrapper.find('main > [inert]').exists()).toBe(true)
    expect(wrapper.find('[inert] button').exists()).toBe(false)
    expect(wrapper.find('header [inert]').exists()).toBe(false)
    expect(wrapper.find('.editor').exists()).toBe(true)
    await wrapper.find('[role="alert"] button').trigger('click')
    expect(wrapper.emitted('lessonRestart')).toEqual([[]])
    wrapper.props('projectQueryRet').isLoading.value = true
    await nextTick()
    wrapper.props('projectQueryRet').data.value = makeLessonProject('Restarted lesson')
    wrapper.props('projectQueryRet').isLoading.value = false
    await nextTick()
    await flushPromises()
    await cancelled
    expect(previous.isDisposed).toBe(true)
    expect(mocks.sessions).toHaveLength(2)
    expect(wrapper.find('.editor').exists()).toBe(true)
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(mocks.sessions[1].program.started).toBe(false)
    mocks.editors[1].value = true
    await flushPromises()
    await mocks.sessions[1].program.options.onStarted(mocks.sessions[1].program.getSignal())
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('cancels editor readiness when leaving the Playground', async () => {
    const wrapper = mountPlayground()
    await flushPromises()
    const session = mocks.sessions[0]
    expect(session.program.started).toBe(false)
    wrapper.unmount()
    await flushPromises()
    expect(session.isDisposed).toBe(true)
    expect(session.program.started).toBe(false)
  })

  it('shows a preparation error and rebuilds the session under one loading cover on retry', async () => {
    mocks.loadMonaco.mockRejectedValueOnce(new Error('Monaco unavailable'))
    const wrapper = mountPlayground()
    await flushPromises()
    const session = mocks.sessions[0]
    expect(wrapper.find('[role="alert"] button').text()).toBe('Retry')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('[role="alert"] button').exists()).toBe(true)
    expect(wrapper.find('main > [inert]').exists()).toBe(true)

    let loaded!: (monaco: object) => void
    mocks.loadMonaco.mockImplementationOnce(() => new Promise((resolve) => (loaded = resolve)))
    await wrapper.find('[role="alert"] button').trigger('click')
    expect(wrapper.find('[role="alert"] button').exists()).toBe(false)
    expect(wrapper.findAll('[role="status"] .detailed-loading')).toHaveLength(1)
    expect(wrapper.find('.editor').exists()).toBe(false)

    await flushPromises()
    expect(mocks.loadMonaco).toHaveBeenCalledTimes(2)
    loaded({})
    await flushPromises()
    expect(mocks.sessions).toHaveLength(2)
    expect(session.isDisposed).toBe(true)
    expect(session.codeEditor).toBeNull()
    const replacement = mocks.sessions[1]
    expect(replacement.codeEditor).not.toBeNull()
    expect(wrapper.find('.editor').exists()).toBe(true)
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    mocks.editors[0].value = true
    await flushPromises()
    await replacement.program.options.onStarted(replacement.program.getSignal())
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('main [inert]').exists()).toBe(false)
  })
})

describe('Playground lesson progress', () => {
  it('forwards learner project changes made after startup', async () => {
    const wrapper = mountPlayground()
    await flushPromises()
    const session = mocks.sessions[0]
    mocks.editors[0].value = true
    await flushPromises()
    session.editorState.editing.dirty = true
    await nextTick()
    expect(wrapper.emitted('lessonProgressed')).toBeUndefined()

    await session.program.options.onStarted(session.program.getSignal())
    session.editorState.editing.dirty = true
    await nextTick()
    expect(wrapper.emitted('lessonProgressed')).toEqual([[]])
  })
})
