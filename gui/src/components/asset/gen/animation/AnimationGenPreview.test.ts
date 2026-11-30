import { shallowMount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import { fromBlob } from '@/models/common/file'
import type { AnimationGen } from '@/models/spx/gen/animation-gen'
import GenLoading from '../common/GenLoading.vue'
import AnimationGenPreview from './AnimationGenPreview.vue'
import AnimationVideoPreview from './AnimationVideoPreview.vue'

vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: (...args: unknown[]) => unknown) => ({ fn, isLoading: { value: false } })
}))
vi.mock('../..', () => ({
  useRenameAnimationGen: () => vi.fn()
}))

describe('AnimationGenPreview', () => {
  it('keeps GenLoading mounted with completed=true when video generation finishes so an active game can celebrate', async () => {
    const gen = reactive({
      name: 'walk',
      video: null as ReturnType<typeof fromBlob> | null,
      framesConfig: null as { startTime: number; duration: number; interval: number } | null,
      result: null,
      generateVideoState: { status: 'running' as 'initial' | 'running' | 'finished' | 'failed', timeLeft: 12 },
      finishState: { status: 'initial' as const },
      finish: vi.fn(),
      resetFinishState: vi.fn(),
      setFramesConfig: vi.fn()
    })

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

    const loadingDuringRun = wrapper.findComponent(GenLoading)
    expect(loadingDuringRun.exists()).toBe(true)
    expect(loadingDuringRun.props('visible')).toBe(true)
    expect(loadingDuringRun.props('completed')).toBe(false)
    expect(loadingDuringRun.props('playable')).toBe(true)

    gen.video = fromBlob('walk.mp4', new Blob(['video'], { type: 'video/mp4' }))
    gen.framesConfig = { startTime: 0, duration: 1000, interval: 100 }
    gen.generateVideoState = { status: 'finished', timeLeft: 0 }
    // Wait for AnimationGenPreview to update props after generation finishes.
    await nextTick()

    const loadingAfterFinish = wrapper.findComponent(GenLoading)
    expect(loadingAfterFinish.exists()).toBe(true)
    expect(loadingAfterFinish.props('visible')).toBe(false)
    expect(loadingAfterFinish.props('completed')).toBe(true)
    expect(wrapper.findComponent(AnimationVideoPreview).exists()).toBe(true)
  })
})
