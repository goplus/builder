import { mount } from '@vue/test-utils'
import type { HostHTTPTransport } from '@xbuilder/hosthttp'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promiseForSignal } from '@/utils/disposable'
import { FS } from '@/models/common/fs'
import { GameProject } from '@/models/game/project'
import type { SpxLog } from './spx-log'
import ProjectRunner from './ProjectRunner.vue'

const ensureAccessToken = vi.hoisted(() => vi.fn<() => Promise<string | null>>())
vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: null, ensureAccessToken }) }))
vi.mock('@/utils/img-rendering', async () => {
  const { ref } = await import('vue')
  return { useRenderableImageUrl: () => [ref(null), ref(false)] }
})
vi.mock('@/models/common/hash', () => ({ hashFiles: async () => 'files-hash' }))
vi.mock('@/apis/common', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/common')>()),
  client: { urlFor: (path: string) => new URL(path, 'https://api.test') }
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

describe('ProjectRunner', () => {
  async function startAIRunner() {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const project = new GameProject(new FS())
    project.stage.setCode('var player ai.Player')
    project.setAIDescription('A test game', '')
    const wrapper = mount(ProjectRunner, {
      attachTo: document.body,
      global: { mocks: { $t: (msg: { en: string }) => msg.en } },
      props: { project }
    })
    disposers.push(() => wrapper.unmount())
    const runnerWindow = wrapper.find('iframe').element.contentWindow as Window & typeof globalThis
    const setDescription = vi.fn<(description: string | null) => void>()
    const setTransport = vi.fn<(transport: HostHTTPTransport | null) => void>()
    Object.assign(runnerWindow, {
      initEngine: async () => {},
      initGame: async () => {},
      xbuilder_set_username: () => {},
      xbuilder_set_ai_description: setDescription,
      xbuilder_set_ai_interaction_transport: setTransport,
      xbuilder_set_project_key: () => {},
      onGameError: () => {},
      onGameExit: () => {},
      onEngineCrash: () => {},
      startGame: async () => {},
      stopGame: async () => {}
    })
    runnerWindow.dispatchEvent(new Event('runnerReady'))
    const runner = wrapper.vm as InstanceType<typeof ProjectRunner>
    await runner.run()
    const transport = setTransport.mock.calls[0][0]
    if (transport == null) throw new Error('AI transport expected')

    vi.stubGlobal('fetch', fetch)
    disposers.push(() => vi.unstubAllGlobals())
    return { project, transport, fetch, wrapper, runner, setTransport, setDescription }
  }

  it('reports preparation progress on rerun before reading the game', async () => {
    const { runner, wrapper, project, setDescription } = await startAIRunner()
    project.setAIDescription('', '')
    await wrapper.setProps({
      project: {
        key: project.key,
        displayName: project.displayName,
        thumbnail: null,
        usesAIInteraction: () => true,
        async exportGame({ reporter }) {
          reporter.report(0.5)
          expect(runner.state).toMatchObject({ type: 'starting', progress: { desc: { zh: '准备项目数据中...' } } })
          return { ...project.exportGame(), metadata: { ...project.exportGame().metadata, aiDescription: 'Updated' } }
        }
      }
    })
    await runner.rerun()
    expect(setDescription).toHaveBeenLastCalledWith('Updated')
  })

  it('cancels preparation and hides progress on stop', async () => {
    const { wrapper, runner, setDescription } = await startAIRunner()
    await wrapper.setProps({
      project: {
        key: null,
        displayName: '',
        thumbnail: null,
        usesAIInteraction: () => true,
        exportGame: ({ signal }) => promiseForSignal(signal)
      }
    })
    const run = runner.run()
    const cancelled = expect(run).rejects.toMatchObject({ name: 'Cancelled' })
    expect(runner.state.type).toBe('starting')
    await runner.stop()
    await cancelled
    expect(runner.state.type).toBe('initial')
    expect(setDescription).toHaveBeenCalledOnce()
  })

  it('focuses the running game canvas and skips the covered iframe during Tab navigation', async () => {
    const { wrapper, runner } = await startAIRunner()
    const frame = wrapper.get('iframe').element
    const doc = frame.contentDocument!
    const canvas = doc.createElement('canvas')
    canvas.id = 'game-canvas'
    canvas.tabIndex = 2
    doc.body.append(canvas)

    expect(frame.hasAttribute('tabindex')).toBe(false)
    runner.focus()
    expect(doc.activeElement).toBe(canvas)

    await runner.stop()
    expect(frame.tabIndex).toBe(-1)
    canvas.blur()
    runner.focus()
    expect(doc.activeElement).not.toBe(canvas)
  })

  it('rejects AI games with no description before waiting for the engine', async () => {
    const project = new GameProject(new FS())
    project.stage.setCode('var player ai.Player')
    const wrapper = mount(ProjectRunner, {
      attachTo: document.body,
      global: { mocks: { $t: (msg: { en: string }) => msg.en } },
      props: { project }
    })
    disposers.push(() => wrapper.unmount())
    await expect(wrapper.vm.run()).rejects.toThrow('no AI description')
    expect(wrapper.text()).toContain('Failed to run project')
    expect(wrapper.emitted('start')).toBeUndefined()
    expect(project.aiDescription).toBe('')
    expect(project.aiDescriptionHash).toBe('')
  })

  it('clears the AI description and transport when the next project does not use AI', async () => {
    const { wrapper, runner, setDescription, setTransport } = await startAIRunner()
    await runner.stop()
    const project = new GameProject(new FS())
    project.setAIDescription('Old', 'saved')
    await wrapper.setProps({ project })
    await runner.run()

    expect(setDescription.mock.calls).toEqual([['A test game'], [null]])
    expect(project.export().metadata).toMatchObject({ aiDescription: 'Old', aiDescriptionHash: 'saved' })
    expect(setTransport).toHaveBeenNthCalledWith(2, null)
  })

  it.each([null, ''])('forwards the backend 401 when the access token is %j', async (token) => {
    ensureAccessToken.mockResolvedValueOnce(token)
    const body = '{"code":40100,"msg":"Unauthorized"}'
    const { transport, fetch } = await startAIRunner()
    fetch.mockResolvedValueOnce(new Response(body, { status: 401 }))
    const result = await transport.request({ method: 'POST', path: '/turns', body: '{}' }, new AbortController().signal)

    expect(result).toMatchObject({ status: 401, body })
    expect(fetch.mock.calls[0][0]).toBe('https://api.test/ai-interaction/turns')
    expect(new Headers(fetch.mock.calls[0][1]?.headers).has('Authorization')).toBe(false)
  })

  it.each(['unmount', 'rerun'])('cancels host requests on %s without a WASM abort', async (action) => {
    const { transport, fetch, wrapper, runner, setTransport } = await startAIRunner()
    const signal = new AbortController().signal
    const request = { method: 'POST', path: '/turns', body: '{}' }
    fetch.mockImplementationOnce(async (_, init) => {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    })
    const pending = transport.request(request, signal)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    if (action === 'unmount') wrapper.unmount()
    else await runner.stop()

    expect(signal.aborted).toBe(false)
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
    await expect(pending).rejects.toThrow('HTTP request canceled')
    await expect(transport.request(request, signal)).rejects.toThrow('HTTP request canceled')
    expect(fetch).toHaveBeenCalledTimes(1)

    if (action === 'rerun') {
      await runner.run()
      const next = setTransport.mock.calls[1][0]
      if (next == null) throw new Error('AI transport expected')
      fetch.mockResolvedValueOnce(new Response('{}'))
      expect((await next.request(request, signal)).status).toBe(200)
    }
  })

  it('returns to the initial state when stopped before the runner page is ready', async () => {
    const wrapper = mount(ProjectRunner, {
      attachTo: document.body,
      global: { mocks: { $t: (msg: { en: string }) => msg.en } },
      props: { project: new GameProject(new FS()) }
    })
    disposers.push(() => wrapper.unmount())
    const runner = wrapper.vm as InstanceType<typeof ProjectRunner>
    const focus = vi.spyOn(wrapper.get('iframe').element, 'focus')
    const run = runner.run().catch((err) => err)
    expect(runner.state.type).toBe('starting')
    runner.focus()
    expect(focus).not.toHaveBeenCalled()
    await runner.stop()
    expect(await run).toMatchObject({ name: 'Cancelled' })
    expect(runner.state.type).toBe('initial')
  })

  it('emits start before starting the game, so the logs the game prints while starting come after it', async () => {
    const events: string[] = []
    const wrapper = mount(ProjectRunner, {
      attachTo: document.body,
      global: { mocks: { $t: (msg: { en: string }) => msg.en } },
      props: {
        project: new GameProject(new FS()),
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
      xbuilder_set_ai_description: () => {},
      xbuilder_set_ai_interaction_transport: () => {},
      xbuilder_set_project_key: () => {},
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

  describe('project key', () => {
    async function runForKeys(project: GameProject, projectDuringStart?: GameProject) {
      const keys: string[] = []
      const currentProject = shallowRef(project)
      const Host = defineComponent(() => () => h(ProjectRunner, { project: currentProject.value }))
      const wrapper = mount(Host, {
        attachTo: document.body,
        global: { mocks: { $t: (msg: { en: string }) => msg.en } }
      })
      disposers.push(() => wrapper.unmount())
      const runnerWindow = wrapper.find('iframe').element.contentWindow as Window & typeof globalThis
      Object.assign(runnerWindow, {
        initEngine: async () => {},
        initGame: async () => {
          if (projectDuringStart == null) return
          currentProject.value = projectDuringStart
          await nextTick()
        },
        xbuilder_set_username: () => {},
        xbuilder_set_ai_description: () => {},
        xbuilder_set_ai_interaction_transport: () => {},
        xbuilder_set_project_key: (key: string) => keys.push(key),
        onGameError: () => {},
        onGameExit: () => {},
        onEngineCrash: () => {},
        startGame: async () => {}
      })
      runnerWindow.dispatchEvent(new Event('runnerReady'))
      const runner = wrapper.findComponent(ProjectRunner)
      await (runner.vm as unknown as { run(): Promise<string> }).run()
      return keys
    }

    it("passes the project's key to the runtime", async () => {
      expect(await runForKeys(new GameProject(new FS(), 'course:7'))).toEqual(['course:7'])
    })

    it('keeps the key of the project the run started with', async () => {
      expect(
        await runForKeys(new GameProject(new FS(), 'project:42'), new GameProject(new FS(), 'project:43'))
      ).toEqual(['project:42'])
    })

    it('passes an empty key when the project has none', async () => {
      expect(await runForKeys(new GameProject(new FS()))).toEqual([''])
    })
  })
})
