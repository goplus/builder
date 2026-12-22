import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { Cancelled } from '@/utils/exception'
import { Visibility, type ProjectData } from '@/apis/project'
import type { XBuilderRunnerCommand, XBuilderRunnerState } from './protocol'
import XBuilderRunnerFrame from './XBuilderRunnerFrame.vue'

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  bridge: null as null | {
    handleCommand: (command: XBuilderRunnerCommand) => Promise<void>
    handleControls: (visible: boolean) => void
    states: XBuilderRunnerState[]
  },
  runner: null as null | {
    run: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    focus: ReturnType<typeof vi.fn>
    finishStarting(): void
    exit(): void
  }
}))

vi.mock('@/models/common/cloud', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/models/common/cloud')>()),
  cloudHelpers: { load: mocks.load }
}))

vi.mock('@/models/game/project', () => ({
  GameProject: class {
    async load() {}
  }
}))

vi.mock('@/setup', async () => ({ getUIConfig: (await import('@/setup/i18n')).getUIConfig }))

vi.mock('./frame-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./frame-bridge')>()),
  connectFrameBridge: (
    _self: Window,
    _parentOrigin: string,
    handleCommand: (command: XBuilderRunnerCommand) => Promise<void>,
    handleControls: (visible: boolean) => void
  ) => {
    const states: XBuilderRunnerState[] = []
    mocks.bridge = { handleCommand, handleControls, states }
    return { postState: (state: XBuilderRunnerState) => states.push(state), dispose: () => {} }
  }
}))

// A runner whose startup finishes only when the test says so.
vi.mock('@/components/project/game/runner/ProjectRunner.vue', async () => {
  const { defineComponent, h, shallowRef } = await import('vue')
  return {
    default: defineComponent({
      emits: ['exit'],
      setup(_, { emit, expose }) {
        const state = shallowRef<{ type: string; progress?: { percentage: number } }>({ type: 'initial' })
        let starting: { resolve(): void; reject(err: unknown): void } | null = null
        const runner = {
          run: vi.fn(() => {
            state.value = { type: 'starting', progress: { percentage: 0.5 } }
            return new Promise<void>((resolve, reject) => (starting = { resolve, reject }))
          }),
          stop: vi.fn(async () => {
            starting?.reject(new Cancelled('stop'))
            starting = null
            state.value = { type: 'initial' }
            emit('exit')
          }),
          focus: vi.fn(),
          finishStarting() {
            state.value = { type: 'running' }
            starting?.resolve()
            starting = null
          },
          exit() {
            emit('exit')
          }
        }
        mocks.runner = runner
        expose({ state, run: runner.run, stop: runner.stop, focus: runner.focus })
        return () => h('div', { class: 'project-runner' })
      }
    })
  }
})

function publishedProject(): ProjectData {
  return { visibility: Visibility.Public, latestRelease: {} } as ProjectData
}

/** Resolves the project load with the given project data, which decides whether published content is used. */
function deferLoad() {
  let settle!: (data: ProjectData | Error) => void
  mocks.load.mockImplementation(
    (_owner: string, _name: string, preferPublished: (data: ProjectData) => boolean) =>
      new Promise((resolve, reject) => {
        settle = (data) => {
          if (data instanceof Error) return reject(data)
          try {
            preferPublished(data)
            resolve({ metadata: {}, files: {} })
          } catch (err) {
            reject(err)
          }
        }
      })
  )
  return (data: ProjectData | Error) => {
    settle(data)
    return flushPromises()
  }
}

function mountFrame(parentOrigin: string | null = 'https://host.test') {
  return mount(XBuilderRunnerFrame, {
    props: { owner: 'alice', name: 'demo', parentOrigin },
    global: { plugins: [createI18n({ lang: 'en' })] }
  })
}

function lastState() {
  return mocks.bridge!.states.at(-1)
}

beforeEach(() => {
  mocks.bridge = null
  mocks.runner = null
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('XBuilderRunnerFrame', () => {
  it('reports loading and then idle for a published project', async () => {
    const settle = deferLoad()
    mountFrame()
    expect(lastState()).toEqual({ type: 'loading' })
    await settle(publishedProject())
    // Equal states may be posted more than once; the element ignores repeats.
    expect(lastState()).toEqual({ type: 'idle' })
    expect(mocks.load).toHaveBeenCalledWith('alice', 'demo', expect.any(Function))
  })

  it('fails for a project without published content', async () => {
    const settle = deferLoad()
    mountFrame()
    await settle({ visibility: Visibility.Private, latestRelease: {} } as ProjectData)
    const state = lastState()
    expect(state?.type).toBe('failed')
    expect(state?.type === 'failed' && state.error.message.en).toContain('The project is not published')
    expect(mocks.runner).toBeNull()
  })

  it('runs a project once it loads when the run arrives while loading', async () => {
    const settle = deferLoad()
    mountFrame()
    const run = mocks.bridge!.handleCommand('run')
    await settle(publishedProject())
    expect(mocks.runner!.run).toHaveBeenCalledOnce()
    expect(mocks.runner!.focus).toHaveBeenCalledOnce()
    expect(lastState()).toEqual({ type: 'starting', progress: 0.5 })
    mocks.runner!.finishStarting()
    await expect(run).resolves.toBeUndefined()
    expect(lastState()).toEqual({ type: 'running' })
  })

  it('rejects commands that arrive while loading if the load fails', async () => {
    const settle = deferLoad()
    mountFrame()
    const run = mocks.bridge!.handleCommand('run').catch((err) => err)
    await settle(new Error('network down'))
    expect(await run).toBeInstanceOf(Error)
    expect(lastState()).toMatchObject({ type: 'failed' })
  })

  it('settles a run without failure when it is stopped during startup', async () => {
    const settle = deferLoad()
    mountFrame()
    await settle(publishedProject())
    const run = mocks.bridge!.handleCommand('run')
    await flushPromises()
    await mocks.bridge!.handleCommand('stop')
    await expect(run).resolves.toBeUndefined()
    // The exit caused by the stop is not reported as `exited`.
    expect(lastState()).toEqual({ type: 'idle' })
  })

  it('reports exited when the game exits by itself and runs again after that', async () => {
    const settle = deferLoad()
    mountFrame()
    await settle(publishedProject())
    const run = mocks.bridge!.handleCommand('run')
    await flushPromises()
    mocks.runner!.finishStarting()
    await run
    mocks.runner!.exit()
    await flushPromises()
    expect(lastState()).toEqual({ type: 'exited' })

    void mocks.bridge!.handleCommand('run')
    await flushPromises()
    expect(mocks.runner!.run).toHaveBeenCalledTimes(2)
    expect(lastState()).toEqual({ type: 'starting', progress: 0.5 })
  })

  it('hides built-in controls when embedded until the parent shows them', async () => {
    const settle = deferLoad()
    const wrapper = mountFrame()
    await settle(publishedProject())
    expect(wrapper.find('button').exists()).toBe(false)

    mocks.bridge!.handleControls(true)
    await flushPromises()
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(mocks.runner!.run).toHaveBeenCalledOnce()
    await flushPromises()
    expect(wrapper.find('button').text()).toBe('Stop')
  })

  it('shows built-in controls when opened directly', async () => {
    const settle = deferLoad()
    const wrapper = mountFrame(null)
    await settle(publishedProject())
    expect(mocks.bridge).toBeNull()
    expect(wrapper.find('button').text()).toBe('Run')
  })
})
