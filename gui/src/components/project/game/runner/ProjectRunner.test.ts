import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import type { SpxLog } from './spx-log'
import ProjectRunner from './ProjectRunner.vue'
import { useProvideRunIdentity } from './run-identity'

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
      xbuilder_set_run_identity: () => {},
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

  describe('run identity', () => {
    async function runWithIdentity(project: GameProject, provided?: string | null, projectDuringStart?: GameProject) {
      const identities: string[] = []
      const currentProject = shallowRef(project)
      const Host = defineComponent(() => {
        if (provided !== undefined) useProvideRunIdentity(provided)
        return () => h(ProjectRunner, { project: currentProject.value })
      })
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
        xbuilder_set_run_identity: (identity: string) => identities.push(identity),
        onGameError: () => {},
        onGameExit: () => {},
        onEngineCrash: () => {},
        startGame: async () => {}
      })
      runnerWindow.dispatchEvent(new Event('runnerReady'))
      const runner = wrapper.findComponent(ProjectRunner)
      await (runner.vm as unknown as { run(): Promise<string> }).run()
      return identities
    }

    function projectWithID(id: string) {
      const project = new GameProject('owner', 'name')
      project.id = id
      return project
    }

    it("uses the project's identity", async () => {
      expect(await runWithIdentity(projectWithID('42'))).toEqual(['project:42'])
    })

    it('uses an identity provided by an ancestor in place of the project one', async () => {
      expect(await runWithIdentity(projectWithID('42'), 'course:7')).toEqual(['course:7'])
    })

    it("falls back to the project's identity when the provided one is absent", async () => {
      expect(await runWithIdentity(projectWithID('42'), null)).toEqual(['project:42'])
    })

    it('keeps the identity of the project the run started with', async () => {
      expect(await runWithIdentity(projectWithID('42'), undefined, projectWithID('43'))).toEqual(['project:42'])
    })

    it('runs without identity when there is none', async () => {
      expect(await runWithIdentity(new GameProject())).toEqual([''])
      expect(await runWithIdentity(projectWithID(''))).toEqual([''])
    })
  })
})
