import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put before `@/apis/aigc` imports so the mock is registered first
import { initDayjs } from '@/setup/dayjs'
import { Cancelled } from '@/utils/exception'
import { createRadar } from '@/utils/radar'
import { registerPlayer, stopCurrentPlayer } from '@/utils/player-registry'
import { makeGameProject } from '@/models/game/common/test'
import type { Sound } from '@/models/game/sound'
import { UIConfigProvider, UICornerIcon } from '@/components/ui'
import SoundGenModal from './SoundGenModal.vue'

initDayjs()
const aigcMock = setupAigcMock()

const mockConfirm = vi.fn()
const mockMessageError = vi.fn()
const mockListAssets = vi.fn()
const mockAsset2Sound = vi.fn()
const mockEnsureSignedIn = vi.fn()

vi.mock('@/utils/user', () => ({
  useEnsureSignedIn: () => mockEnsureSignedIn
}))

vi.mock('@lottiefiles/dotlottie-vue', () => ({
  DotLottieVue: defineComponent({ render: () => null })
}))

vi.mock('@/apis/asset', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/apis/asset')>()
  return {
    ...actual,
    listAssets: (...args: unknown[]) => mockListAssets(...args)
  }
})

vi.mock('@/models/game/common/asset', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/models/game/common/asset')>()
  return {
    ...actual,
    asset2Sound: (...args: unknown[]) => mockAsset2Sound(...args)
  }
})

vi.mock('@/utils/i18n', () => ({
  useI18n: () => ({
    lang: ref('zh' as const),
    t: (msg: { zh?: string; en?: string }) => msg.zh ?? msg.en ?? ''
  })
}))

vi.mock('@/utils/file', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/file')>()
  return {
    ...actual,
    useFileUrl: () => [ref('blob:mock-audio'), ref(false)]
  }
})

vi.mock('@/utils/audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/audio')>()
  return {
    ...actual,
    useAudioDuration: () => ({ duration: ref(2.5), formattedDuration: ref('2.5s') })
  }
})

vi.mock('@/components/asset/library/SoundItem.vue', () => ({
  default: defineComponent({
    props: { asset: { type: Object, required: true }, selected: { type: Boolean, default: false } },
    emits: ['click'],
    setup(props, { emit }) {
      return () => h('li', { 'data-test': 'library-sound-item', onClick: () => emit('click') }, props.asset.displayName)
    }
  })
}))

vi.mock('../common/GenLoading.vue', () => ({
  default: defineComponent({
    props: { visible: Boolean },
    setup(props) {
      return () => (props.visible ? h('div', { 'data-test': 'gen-loading' }) : null)
    }
  })
}))

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui')>()
  // Floating layers need real layout, and no case here opens them.
  const triggerOnly = defineComponent({
    inheritAttrs: false,
    setup:
      (_props, { slots }) =>
      () =>
        slots.trigger?.()
  })
  return {
    ...actual,
    UIModalDialog: defineComponent({
      props: { visible: Boolean },
      emits: ['update:visible'],
      setup(props, { slots }) {
        return () => (props.visible ? h('div', { 'data-test': 'modal' }, slots.default?.()) : null)
      }
    }),
    UIDropdown: triggerOnly,
    UIDropdownWithTooltip: triggerOnly,
    UITooltip: triggerOnly,
    useConfirmDialog: () => mockConfirm,
    useMessage: () => ({
      info: vi.fn(),
      success: vi.fn(),
      warning: vi.fn(),
      error: mockMessageError,
      withLoading: vi.fn((p: Promise<unknown>) => p)
    })
  }
})

const mountedWrappers: Array<ReturnType<typeof mount>> = []

function mountModal() {
  const project = makeGameProject()
  const onResolved = vi.fn()
  const onCancelled = vi.fn()
  // Pass circular `GameProject` through a host component so vue-test-utils does not recursively walk `props`.
  const Host = defineComponent({
    setup() {
      return () =>
        h(UIConfigProvider, null, {
          default: () =>
            h(SoundGenModal, {
              visible: true,
              project,
              onResolved,
              onCancelled
            })
        })
    }
  })
  const wrapper = mount(Host, {
    global: {
      mocks: { $t: (msg: { zh?: string; en?: string }) => msg.zh ?? msg.en ?? '' },
      plugins: [createRadar()]
    }
  })
  mountedWrappers.push(wrapper)
  return { wrapper, onResolved, onCancelled }
}

function findButtonByText(wrapper: ReturnType<typeof mountModal>['wrapper'], text: string) {
  return wrapper.findAll('button').find((btn) => btn.text().trim() === text)
}

function findModeTabs(wrapper: ReturnType<typeof mountModal>['wrapper']) {
  const buttons = wrapper.findAll('[role="button"]')
  const soundTab = buttons.find((el) => el.text().includes('音效 / 音乐'))
  const speechTab = buttons.find((el) => el.text().includes('角色配音'))
  if (soundTab == null || speechTab == null) throw new Error('Mode tabs not found')
  return [soundTab, speechTab] as const
}

describe('SoundGenModal', () => {
  beforeEach(() => {
    aigcMock.reset()
    mockConfirm.mockReset().mockResolvedValue(undefined)
    mockMessageError.mockReset()
    mockListAssets.mockReset().mockResolvedValue({ data: [], total: 0 })
    mockAsset2Sound.mockReset()
    mockEnsureSignedIn.mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    for (const wrapper of mountedWrappers.splice(0)) {
      wrapper.unmount()
    }
    stopCurrentPlayer()
    vi.useRealTimers()
  })

  it('completes sound enrich -> generate -> select -> adopt flow', async () => {
    const { wrapper, onResolved } = mountModal()

    const textarea = wrapper.find('textarea')
    await textarea.setValue('跳跃音效')

    // First submit triggers enrichment via EnrichableSubmitButton.
    const firstSubmitBtn = findButtonByText(wrapper, '生成')
    expect(firstSubmitBtn).toBeDefined()
    await firstSubmitBtn!.trigger('click')
    await flushPromises()

    expect((textarea.element as HTMLTextAreaElement).value).toContain('跳跃音效')

    // Second submit generates 4 candidates.
    const generateBtn = findButtonByText(wrapper, '生成')
    expect(generateBtn).toBeDefined()
    await generateBtn!.trigger('click')
    await flushPromises()

    const cards = wrapper.findAll('.sound-take-card')
    expect(cards).toHaveLength(4)

    const useBtn = findButtonByText(wrapper, '采用')
    expect(useBtn!.attributes('disabled')).toBeDefined()

    await cards[1].trigger('click')
    expect(cards[1].findComponent(UICornerIcon).exists()).toBe(true)
    expect(useBtn!.attributes('disabled')).toBeUndefined()

    await useBtn!.trigger('click')
    await flushPromises()

    expect(onResolved).toHaveBeenCalledTimes(1)
    const sound = onResolved.mock.calls[0][0] as Sound
    expect(sound.name).toBe('enriched-sound')
  })

  it('synthesizes speech voiceover with an interactive waveform track card', async () => {
    const { wrapper, onResolved } = mountModal()

    const [, speechTab] = findModeTabs(wrapper)
    await speechTab.trigger('click')
    await flushPromises()

    await wrapper.find('textarea').setValue('大家好，欢迎来到游戏！')
    const generateBtn = findButtonByText(wrapper, '生成')
    await generateBtn!.trigger('click')
    await flushPromises()

    const track = wrapper.find('.speech-result-card')
    expect(track.exists()).toBe(true)
    expect(wrapper.findAll('.sound-take-card')).toHaveLength(0)
    expect(track.findComponent(UICornerIcon).exists()).toBe(false)

    const waveform = track.find('.sound-waveform[role="slider"]')
    expect(waveform.exists()).toBe(true)
    expect(waveform.attributes('aria-valuenow')).toBe('0')
    await waveform.trigger('keydown', { key: 'ArrowRight' })
    expect(waveform.attributes('aria-valuenow')).toBe('5')

    const useBtn = findButtonByText(wrapper, '采用')
    expect(useBtn!.attributes('disabled')).toBeUndefined()
    await useBtn!.trigger('click')
    await flushPromises()

    expect(onResolved).toHaveBeenCalledTimes(1)
    const sound = onResolved.mock.calls[0][0] as Sound
    expect(sound.name).toBe('大家好 温柔女声')
  })

  it('requires sign-in before enriching or generating sounds and voiceovers', async () => {
    const { wrapper } = mountModal()
    mockEnsureSignedIn.mockRejectedValueOnce(new Cancelled())

    await wrapper.find('textarea').setValue('跳跃音效')
    await findButtonByText(wrapper, '生成')!.trigger('click')
    await flushPromises()

    expect(mockEnsureSignedIn).toHaveBeenCalledTimes(1)
    expect(aigcMock.enrichSoundSettings).not.toHaveBeenCalled()
    expect(mockMessageError).not.toHaveBeenCalled()

    const [, speechTab] = findModeTabs(wrapper)
    await speechTab.trigger('click')
    await flushPromises()

    mockEnsureSignedIn.mockRejectedValueOnce(new Cancelled())
    await wrapper.find('textarea').setValue('测试台词')
    await findButtonByText(wrapper, '生成')!.trigger('click')
    await flushPromises()

    expect(mockEnsureSignedIn).toHaveBeenCalledTimes(2)
    expect(wrapper.findAll('.sound-take-card')).toHaveLength(0)
    expect(wrapper.findAll('.speech-result-card')).toHaveLength(0)
    expect(mockMessageError).not.toHaveBeenCalled()
  })

  it('stops active audio on tab switch without confirmation and preserves completed outputs', async () => {
    const { wrapper } = mountModal()
    const stopSpy = vi.fn()
    const player = registerPlayer(stopSpy)

    const [soundTab, speechTab] = findModeTabs(wrapper)
    await speechTab.trigger('click')
    await flushPromises()

    await wrapper.find('textarea').setValue('测试台词')
    await findButtonByText(wrapper, '生成')!.trigger('click')
    await flushPromises()

    player.onStart()
    await soundTab.trigger('click')
    await flushPromises()

    expect(stopSpy).toHaveBeenCalledTimes(1)
    expect(mockConfirm).not.toHaveBeenCalled()
    expect(soundTab.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('.sound-take-card')).toHaveLength(0)

    // Returning to speech tab keeps the previously generated voiceover intact.
    await speechTab.trigger('click')
    await flushPromises()
    expect(speechTab.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('.speech-result-card')).toHaveLength(1)
  })

  it('closes immediately when clean, and confirms (stopping audio) when unsaved work exists', async () => {
    const clean = mountModal()
    await clean.wrapper.find('.close').trigger('click')
    await flushPromises()
    expect(mockConfirm).not.toHaveBeenCalled()
    expect(clean.onCancelled).toHaveBeenCalledTimes(1)

    const dirty = mountModal()
    const stopSpy = vi.fn()
    const player = registerPlayer(stopSpy)
    await dirty.wrapper.find('textarea').setValue('森林鸟鸣')
    player.onStart()

    mockConfirm.mockRejectedValueOnce(new Cancelled())
    await dirty.wrapper.find('.close').trigger('click')
    await flushPromises()

    // Cancelling the exit confirmation must not interrupt active preview playback.
    expect(stopSpy).not.toHaveBeenCalled()
    expect(mockConfirm).toHaveBeenCalledTimes(1)
    expect(dirty.onCancelled).not.toHaveBeenCalled()

    mockConfirm.mockResolvedValueOnce(undefined)
    await dirty.wrapper.find('.close').trigger('click')
    await flushPromises()
    expect(stopSpy).toHaveBeenCalledTimes(1)
    expect(dirty.onCancelled).toHaveBeenCalledTimes(1)
  })

  it('adopts a selected library suggestion directly', async () => {
    vi.useFakeTimers()
    const mockSound = { name: 'Library Jump' } as Sound
    mockListAssets.mockResolvedValueOnce({
      data: [{ id: 'asset-1', displayName: 'Library Jump', type: 'sound', files: {} }],
      total: 1
    })
    mockAsset2Sound.mockResolvedValueOnce(mockSound)

    const { wrapper, onResolved } = mountModal()
    await wrapper.find('textarea').setValue('jump')
    vi.advanceTimersByTime(600)
    await flushPromises()

    const item = wrapper.find('[data-test="library-sound-item"]')
    expect(item.exists()).toBe(true)
    await item.trigger('click')

    const useBtn = findButtonByText(wrapper, '采用')
    await useBtn!.trigger('click')
    await flushPromises()

    expect(mockAsset2Sound).toHaveBeenCalledTimes(1)
    expect(onResolved).toHaveBeenCalledWith(mockSound)
  })
})
