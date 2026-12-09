import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import type { SpxLog } from './spx-log'
import ProjectRunner from './ProjectRunner.vue'

vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: null }) }))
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

    function projectWithKey(key: string | null) {
      const project = new GameProject('owner', 'name')
      project.setKey(key)
      return project
    }

    it("passes the project's key to the runtime", async () => {
      expect(await runForKeys(projectWithKey('course:7'))).toEqual(['course:7'])
    })

    it('keeps the key of the project the run started with', async () => {
      expect(await runForKeys(projectWithKey('project:42'), projectWithKey('project:43'))).toEqual(['project:42'])
    })

    it('passes an empty key when the project has none', async () => {
      expect(await runForKeys(projectWithKey(null))).toEqual([''])
    })
  })
})
