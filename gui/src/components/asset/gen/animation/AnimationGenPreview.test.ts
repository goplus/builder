import { shallowMount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import { fromBlob } from '@/models/common/file'
import type { AnimationGen } from '@/models/game/gen/animation-gen'
import GenerationGameLoading from '../common/GenerationGameLoading.vue'
import AnimationGenPreview from './AnimationGenPreview.vue'
import AnimationVideoPreview from './AnimationVideoPreview.vue'

vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: (...args: unknown[]) => unknown) => ({ fn, isLoading: { value: false } })
}))
vi.mock('../..', () => ({ useRenameAnimationGen: () => vi.fn() }))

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
  it('transitions GenerationGameLoading to completed=true on finish and remounts when switching AnimationGen', async () => {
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

    const firstLoading = wrapper.getComponent(GenerationGameLoading)
    expect(firstLoading.props()).toMatchObject({ visible: true, completed: false })

    gen.video = fromBlob('walk.mp4', new Blob(['video'], { type: 'video/mp4' }))
    gen.framesConfig = { startTime: 0, duration: 1000, interval: 100 }
    gen.generateVideoState = { status: 'finished', timeLeft: null }
    // Wait for AnimationGenPreview to update props after generation finishes.
    await nextTick()

    expect(wrapper.getComponent(GenerationGameLoading).props()).toMatchObject({ visible: false, completed: true })
    expect(wrapper.findComponent(AnimationVideoPreview).exists()).toBe(true)

    const firstInstance = firstLoading.vm
    await wrapper.setProps({ gen: makeGen('b', 'finished') as unknown as AnimationGen })
    expect(wrapper.getComponent(GenerationGameLoading).vm).not.toBe(firstInstance)
  })
})
