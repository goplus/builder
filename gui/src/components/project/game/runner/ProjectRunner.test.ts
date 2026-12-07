import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import type { SpxLog } from './spx-log'
import ProjectRunner from './ProjectRunner.vue'

vi.mock('@/stores/user', () => ({
  useSignedIn: () => ({ username: null, ensureAccessToken: async () => 'test-token' })
}))
vi.mock('@/utils/img-rendering', async () => {
  const { ref } = await import('vue')
  return { useRenderableImageUrl: () => [ref(null), ref(false)] }
})
vi.mock('@/models/common/hash', () => ({ hashFiles: async () => 'files-hash' }))
vi.mock('@/apis/common', () => ({ client: { urlFor: (path: string) => new URL(path, 'https://api.test') } }))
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
      xbuilder_set_ai_description: () => {},
      xbuilder_set_ai_interaction_request: () => {},
      stopGame: async () => {},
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

  it('keeps authorization in the host and closes the AI request capability when the game stops', async () => {
    const fetch = vi.spyOn(window, 'fetch')
    disposers.push(() => fetch.mockRestore())
    const project = new GameProject()
    project.stage.setCode('var player ai.Player')
    vi.spyOn(project, 'ensureAIDescription').mockResolvedValue('A game')
    const wrapper = mount(ProjectRunner, {
      attachTo: document.body,
      global: { mocks: { $t: (msg: { en: string }) => msg.en } },
      props: { project }
    })
    disposers.push(() => wrapper.unmount())
    const runnerWindow = wrapper.find('iframe').element.contentWindow as Window & typeof globalThis
    const setRequest =
      vi.fn<(request: (path: string, body: string, signal: AbortSignal) => Promise<Response>) => void>()
    Object.assign(runnerWindow, {
      initEngine: async () => {},
      initGame: async () => {},
      xbuilder_set_username: () => {},
      xbuilder_set_ai_description: () => {},
      xbuilder_set_ai_interaction_request: setRequest,
      onGameError: () => {},
      onGameExit: () => {},
      onEngineCrash: () => {},
      startGame: async () => {},
      stopGame: async () => {}
    })
    runnerWindow.dispatchEvent(new Event('runnerReady'))

    const runner = wrapper.vm as unknown as { run(): Promise<string>; stop(): Promise<void> }
    await runner.run()
    const request = setRequest.mock.calls[0][0]
    const signal = new AbortController().signal
    fetch.mockClear().mockImplementation(async () => new Response('{}'))

    await expect(request('/turns', '{}', signal)).resolves.toBeInstanceOf(Response)
    const [url, init] = fetch.mock.calls[0]
    expect(url.toString()).toBe('https://api.test/ai-interaction/turns')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-token')
    expect(init).toMatchObject({ method: 'POST', body: '{}', credentials: 'omit', redirect: 'error' })
    await expect(request('/other', '{}', signal)).rejects.toThrow('Unsupported AI Interaction request')

    await runner.stop()
    await expect(request('/archives', '{}', signal)).rejects.toBeDefined()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
