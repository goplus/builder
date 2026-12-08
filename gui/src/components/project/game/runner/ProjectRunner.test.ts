import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Cancelled } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import { useProvideLocalSpxRuntimeSelection } from './local-runtime-selection'
import { loadLocalSpxRuntime } from './local-runtime'
import type { SpxLog } from './spx-log'
import ProjectRunner from './ProjectRunner.vue'
import ProjectRunnerSurface from './ProjectRunnerSurface.vue'

vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: null }) }))
vi.mock('./local-runtime', () => ({ loadLocalSpxRuntime: vi.fn() }))
vi.mock('@/utils/img-rendering', async () => {
  const { ref } = await import('vue')
  return { useRenderableImageUrl: () => [ref(null), ref(false)] }
})
vi.mock('@/models/common/hash', () => ({ hashFiles: async () => 'files-hash' }))
vi.mock('@/apis/common', () => ({ client: { urlFor: (path: string) => new URL(path, 'https://api.test') } }))
vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMessageHandle: (fn: () => Promise<unknown>) => ({ fn, isLoading: { value: false } })
}))
vi.mock('@/components/ui', () => ({
  UIImg: { name: 'UIImg', render: () => null },
  UIDetailedLoading: { name: 'UIDetailedLoading', render: () => null }
}))

const disposers: Array<() => void> = []
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()))

// The runner page is not served in tests; answer happy-dom's request for it with an empty page.
type HappyDOMFetchSettings = { interceptor: unknown }
const happyDOMFetch = (window as unknown as { happyDOM: { settings: { fetch: HappyDOMFetchSettings } } }).happyDOM
  .settings.fetch
beforeEach(() => {
  const previous = happyDOMFetch.interceptor
  happyDOMFetch.interceptor = {
    beforeAsyncRequest: async ({ request }: { request: Request }) =>
      request.url.endsWith('/runner.html')
        ? new Response('<!doctype html><html></html>', { headers: { 'Content-Type': 'text/html' } })
        : undefined
  }
  disposers.push(() => (happyDOMFetch.interceptor = previous))
})

function spxLogLine(msg: string) {
  return JSON.stringify({
    level: 'INFO',
    time: '2026-11-12T00:00:00Z',
    msg,
    function: 'main',
    file: 'main.spx',
    line: 1
  })
}

function readyRunner(iframe: HTMLIFrameElement, stopGame = async () => {}) {
  const runnerWindow = iframe.contentWindow as Window & typeof globalThis
  const initEngine = vi.fn().mockResolvedValue(null)
  Object.assign(runnerWindow, {
    initEngine,
    initGame: async () => {},
    xbuilder_set_username: () => {},
    startGame: async () => {},
    stopGame,
    onGameError: () => {},
    onGameExit: () => {},
    onEngineCrash: () => {}
  })
  runnerWindow.dispatchEvent(new Event('runnerReady'))
  return initEngine
}

function mountProjects() {
  const provideSelection = vi.fn(useProvideLocalSpxRuntimeSelection)
  const projects = [new GameProject(), new GameProject()]
  const projectIndex = ref<number | null>(0)
  const wrapper = mount(
    defineComponent({
      setup() {
        provideSelection()
        return () =>
          projectIndex.value == null
            ? null
            : h(ProjectRunnerSurface, {
                key: projectIndex.value,
                project: projects[projectIndex.value],
                runnerState: 'initial'
              })
      }
    }),
    {
      attachTo: document.body,
      global: {
        directives: { radar: {} },
        mocks: { $t: (msg: { en: string }) => msg.en }
      }
    }
  )
  disposers.push(() => wrapper.unmount())
  const selection = provideSelection.mock.results[0].value
  const getIframe = () => wrapper.get('iframe').element
  return { wrapper, selection, getIframe, projectIndex }
}

describe('ProjectRunner', () => {
  it('reuses a local runtime across projects and applies a reset on the next run', async () => {
    const baseUrl = '/spx-runtime-preview/runtime'
    const runtime = {
      baseUrl,
      retain: vi.fn(() => vi.fn().mockResolvedValue(undefined)),
      dispose: vi.fn().mockResolvedValue(undefined)
    }
    vi.mocked(loadLocalSpxRuntime).mockResolvedValueOnce(runtime)
    const { wrapper, selection, getIframe, projectIndex } = mountProjects()
    const defaultRunnerUrl = getIframe().src
    await selection.load([])
    expect(getIframe().src).toBe(defaultRunnerUrl)

    const start = wrapper.getComponent(ProjectRunnerSurface).vm.run()
    await flushPromises()
    const iframe = getIframe()
    expect(new URL(iframe.src).pathname).toBe(baseUrl + '/runner.html')
    const initEngine = readyRunner(iframe)
    await start
    expect(initEngine).toHaveBeenCalledWith(
      {
        'ispx.wasm': baseUrl + '/ispx.wasm',
        'engine.wasm': baseUrl + '/engine.wasm',
        'engine.zip': baseUrl + '/engine.zip'
      },
      expect.any(Object)
    )

    projectIndex.value = 1
    await flushPromises()
    expect(new URL(getIframe().src).pathname).toBe(baseUrl + '/runner.html')
    expect(loadLocalSpxRuntime).toHaveBeenCalledOnce()

    await selection.reset()
    expect(new URL(getIframe().src).pathname).toBe(baseUrl + '/runner.html')
    const rerun = wrapper.getComponent(ProjectRunnerSurface).vm.rerun()
    await flushPromises()
    expect(getIframe().src).toBe(defaultRunnerUrl)
    readyRunner(getIframe())
    await rerun
  })

  it('cancels a rerun when leaving the project while the old game stops', async () => {
    const makeRuntime = (id: string) => ({
      baseUrl: '/spx-runtime-preview/' + id,
      retain: vi.fn(() => vi.fn().mockResolvedValue(undefined)),
      dispose: vi.fn().mockResolvedValue(undefined)
    })
    const firstRuntime = makeRuntime('first')
    const nextRuntime = makeRuntime('next')
    vi.mocked(loadLocalSpxRuntime).mockResolvedValueOnce(firstRuntime).mockResolvedValueOnce(nextRuntime)
    const { wrapper, selection, getIframe, projectIndex } = mountProjects()

    await selection.load([])
    const surface = wrapper.getComponent(ProjectRunnerSurface)
    const start = surface.vm.run()
    await flushPromises()
    let finishStop!: () => void
    const stopping = new Promise<void>((resolve) => {
      finishStop = resolve
    })
    const stopGame = vi.fn(() => stopping)
    readyRunner(getIframe(), stopGame)
    await start

    await selection.load([])
    const rerun = surface.vm.rerun()
    const cancelled = vi.fn()
    void rerun.catch(cancelled)
    expect(stopGame).toHaveBeenCalledOnce()
    projectIndex.value = null
    await flushPromises()
    finishStop()
    await flushPromises()

    expect(nextRuntime.retain).not.toHaveBeenCalled()
    expect(cancelled).toHaveBeenCalledWith(expect.any(Cancelled))
  })

  it('emits start before starting the game, so the logs the game prints while starting come after it', async () => {
    const events: string[] = []
    const wrapper = mount(ProjectRunner, {
      attachTo: document.body,
      global: { mocks: { $t: (msg: { en: string }) => msg.en } },
      props: {
        project: new GameProject(),
        onStart: () => events.push('start'),
        onLog: (log: SpxLog) => events.push(`log ${log.msg}`)
      }
    })
    disposers.push(() => wrapper.unmount())
    const runnerWindow = wrapper.find('iframe').element.contentWindow as Window & typeof globalThis
    Object.assign(runnerWindow, {
      initEngine: async () => {},
      initGame: async () => {},
      xbuilder_set_username: () => {},
      onGameError: () => {},
      onGameExit: () => {},
      onEngineCrash: () => {},
      startGame: async () => {
        events.push('startGame')
        runnerWindow.console.log(spxLogLine('printed at the top level'))
      }
    })
    runnerWindow.dispatchEvent(new Event('runnerReady'))

    await (wrapper.vm as unknown as { run(): Promise<string> }).run()

    expect(events).toEqual(['start', 'startGame', 'log printed at the top level'])
  })
})
