import { shallowMount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import { fromBlob } from '@/models/common/file'
import type { AnimationGen } from '@/models/spx/gen/animation-gen'
import GenerationGameLoading from '../common/GenerationGameLoading.vue'
import AnimationGenPreview from './AnimationGenPreview.vue'
import AnimationVideoPreview from './AnimationVideoPreview.vue'

vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: (...args: unknown[]) => unknown) => ({ fn, isLoading: { value: false } })
}))
vi.mock('../..', () => ({
  useRenameAnimationGen: () => vi.fn()
}))

function makeGen(id: string, status: 'initial' | 'running' | 'finished' | 'failed') {
  return reactive({
    id,
    name: `anim-${id}`,
    video: status === 'finished' ? fromBlob(`${id}.mp4`, new Blob(['video'], { type: 'video/mp4' })) : null,
    framesConfig: status === 'finished' ? { startTime: 0, duration: 1000, interval: 100 } : null,
    result: null,
    generateVideoState: { status, timeLeft: status === 'running' ? 12 : null },
    finishState: { status: 'initial' as const },
    finish: vi.fn(),
    resetFinishState: vi.fn(),
    setFramesConfig: vi.fn()
  })
}

describe('AnimationGenPreview', () => {
  it('keeps GenerationGameLoading mounted with completed=true when video generation finishes so an active game can celebrate', async () => {
    const gen = makeGen('a', 'running')

    const wrapper = shallowMount(AnimationGenPreview, {
      props: { gen: gen as unknown as AnimationGen },
      global: {
        stubs: {
          GenPreview: { template: '<div><slot name="ops" /><slot /></div>' },
          PreviewWithCheckerboardBg: { template: '<div><slot /></div>' }
        },
        plugins: [createI18n({ lang: 'en' }), createRadar()]
      }
    })

    const loadingDuringRun = wrapper.findComponent(GenerationGameLoading)
    expect(loadingDuringRun.exists()).toBe(true)
    expect(loadingDuringRun.props('visible')).toBe(true)
    expect(loadingDuringRun.props('completed')).toBe(false)

    gen.video = fromBlob('walk.mp4', new Blob(['video'], { type: 'video/mp4' }))
    gen.framesConfig = { startTime: 0, duration: 1000, interval: 100 }
    gen.generateVideoState = { status: 'finished', timeLeft: null }
    // Wait for AnimationGenPreview to update props after generation finishes.
    await nextTick()

    const loadingAfterFinish = wrapper.findComponent(GenerationGameLoading)
    expect(loadingAfterFinish.exists()).toBe(true)
    expect(loadingAfterFinish.props('visible')).toBe(false)
    expect(loadingAfterFinish.props('completed')).toBe(true)
    expect(wrapper.findComponent(AnimationVideoPreview).exists()).toBe(true)
  })

  it('remounts GenerationGameLoading when switching to another AnimationGen so game state never leaks across animations', async () => {
    const runningGen = makeGen('a', 'running')
    const finishedGen = makeGen('b', 'finished')

    const wrapper = shallowMount(AnimationGenPreview, {
      props: { gen: runningGen as unknown as AnimationGen },
      global: {
        stubs: {
          GenPreview: { template: '<div><slot name="ops" /><slot /></div>' },
          PreviewWithCheckerboardBg: { template: '<div><slot /></div>' }
        },
        plugins: [createI18n({ lang: 'en' }), createRadar()]
      }
    })

    const firstInstance = wrapper.getComponent(GenerationGameLoading).vm
    await wrapper.setProps({ gen: finishedGen as unknown as AnimationGen })
    const secondInstance = wrapper.getComponent(GenerationGameLoading).vm
    expect(secondInstance).not.toBe(firstInstance)
  })
})
