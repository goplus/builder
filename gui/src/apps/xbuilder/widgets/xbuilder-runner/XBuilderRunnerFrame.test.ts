import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { Cancelled } from '@/utils/exception'
import { Visibility, type ProjectData } from '@/apis/project'
import type { XBuilderRunnerIntent, XBuilderRunnerState } from './protocol'
import XBuilderRunnerFrame from './XBuilderRunnerFrame.vue'

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  bridge: null as null | {
    handleIntent: (intent: XBuilderRunnerIntent) => void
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
    handleIntent: (intent: XBuilderRunnerIntent) => void,
    handleControls: (visible: boolean) => void
  ) => {
    const states: XBuilderRunnerState[] = []
    mocks.bridge = { handleIntent, handleControls, states }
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

/** Sends an intent from the embedding page and lets the frame act on it. */
function request(playing: boolean, restart = 0) {
  mocks.bridge!.handleIntent({ playing, restart })
  return flushPromises()
}

async function mountLoaded() {
  const settle = deferLoad()
  const wrapper = mountFrame()
  await settle(publishedProject())
  return wrapper
}

async function startRunning(restart = 0) {
  await request(true, restart)
  mocks.runner!.finishStarting()
  await flushPromises()
}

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

  it('runs once the project loads when asked to while loading', async () => {
    const settle = deferLoad()
    mountFrame()
    await request(true)
    await settle(publishedProject())
    expect(mocks.runner!.run).toHaveBeenCalledOnce()
    expect(mocks.runner!.focus).toHaveBeenCalledOnce()
    expect(lastState()).toEqual({ type: 'starting', progress: 0.5 })
    mocks.runner!.finishStarting()
    await flushPromises()
    expect(lastState()).toEqual({ type: 'running' })
  })

  it.each([
    ['run', [true, 0]],
    ['rerun', [true, 1]]
  ] as const)('follows the last request made while loading: %s, then stop', async (_, [playing, restart]) => {
    const settle = deferLoad()
    mountFrame()
    await request(playing, restart)
    await request(false, restart)
    await settle(publishedProject())
    expect(mocks.runner!.run).not.toHaveBeenCalled()
    expect(lastState()).toEqual({ type: 'idle' })
  })

  it('reports the load failure when asked to run while loading', async () => {
    const settle = deferLoad()
    mountFrame()
    await request(true)
    await settle(new Error('network down'))
    expect(lastState()).toMatchObject({ type: 'failed' })
    expect(mocks.runner).toBeNull()
  })

  it('stops a run during startup without reporting a failure or an exit', async () => {
    await mountLoaded()
    await request(true)
    expect(lastState()).toEqual({ type: 'starting', progress: 0.5 })
    await request(false)
    expect(mocks.runner!.stop).toHaveBeenCalledOnce()
    expect(lastState()).toEqual({ type: 'idle' })
  })

  it('keeps a running game when asked to run, and restarts it when asked to rerun', async () => {
    await mountLoaded()
    await startRunning()
    await request(true)
    expect(mocks.runner!.run).toHaveBeenCalledOnce()
    expect(mocks.runner!.stop).not.toHaveBeenCalled()

    await request(true, 1)
    expect(mocks.runner!.stop).toHaveBeenCalledOnce()
    expect(mocks.runner!.run).toHaveBeenCalledTimes(2)
    expect(lastState()).toEqual({ type: 'starting', progress: 0.5 })
  })

  it('reports exited when the game exits by itself and runs again when asked', async () => {
    await mountLoaded()
    await startRunning()
    mocks.runner!.exit()
    await flushPromises()
    expect(lastState()).toEqual({ type: 'exited' })

    await request(true)
    expect(mocks.runner!.run).toHaveBeenCalledTimes(2)
    expect(lastState()).toEqual({ type: 'starting', progress: 0.5 })
  })

  it('hides built-in controls when embedded until the parent shows them', async () => {
    const wrapper = await mountLoaded()
    expect(wrapper.find('button').exists()).toBe(false)

    mocks.bridge!.handleControls(true)
    await flushPromises()
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(mocks.runner!.run).toHaveBeenCalledOnce()
    expect(wrapper.find('button').text()).toBe('Stop')
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(mocks.runner!.stop).toHaveBeenCalledOnce()
    expect(lastState()).toEqual({ type: 'idle' })
  })

  it('shows built-in controls when opened directly', async () => {
    const settle = deferLoad()
    const wrapper = mountFrame(null)
    await settle(publishedProject())
    expect(mocks.bridge).toBeNull()
    expect(wrapper.find('button').text()).toBe('Run')
  })
})
