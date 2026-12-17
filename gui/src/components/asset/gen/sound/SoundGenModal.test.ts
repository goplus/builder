import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useContentSize } from '@/utils/dom'
import { Cancelled } from '@/utils/exception'
import type { GameProject } from '@/models/game/project'
import SoundDotLoading from './SoundDotLoading.vue'
import SoundGenModal, { type SoundGenMode } from './SoundGenModal.vue'
import SoundTakeCard from './SoundTakeCard.vue'
import SoundWaveform from './SoundWaveform.vue'
import SpeechResultCard from './SpeechResultCard.vue'
import type { SoundSample } from './audio'

const mockGenerateSoundSamples = vi.fn()
const mockGenerateSpeechSample = vi.fn()
const mockGetVoicePreview = vi.fn()
const mockEnrichSoundSettings = vi.fn()
const mockConfirm = vi.fn()
const mockCreateSound = vi.fn()
const mockRegisterPlayer = vi.fn()
const mockListAssets = vi.fn()
const mockAsset2Sound = vi.fn()

vi.mock('./audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./audio')>()
  return {
    ...actual,
    generateSoundSamples: (...args: unknown[]) => mockGenerateSoundSamples(...args),
    generateSpeechSample: (...args: unknown[]) => mockGenerateSpeechSample(...args),
    getVoicePreview: (...args: unknown[]) => mockGetVoicePreview(...args)
  }
})

vi.mock('@/apis/aigc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/apis/aigc')>()
  return {
    ...actual,
    enrichSoundSettings: (...args: unknown[]) => mockEnrichSoundSettings(...args)
  }
})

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

vi.mock('@/components/asset/library/SoundItem.vue', () => ({
  default: defineComponent({
    name: 'SoundItemStub',
    props: {
      asset: { type: Object, required: true },
      selected: { type: Boolean, default: false }
    },
    emits: ['click'],
    setup(props, { emit }) {
      return () =>
        h(
          'li',
          {
            'data-test': 'library-sound-item',
            'data-id': props.asset.id,
            'data-selected': String(props.selected),
            onClick: () => emit('click')
          },
          props.asset.displayName
        )
    }
  })
}))

vi.mock('@/models/game/gen/common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/models/game/gen/common')>()
  return {
    ...actual,
    getProjectSettings: vi.fn(() => ({
      name: 'demo',
      description: '',
      artStyle: 'unspecified',
      perspective: 'unspecified'
    }))
  }
})

vi.mock('@/utils/dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/dom')>()
  return {
    ...actual,
    useContentSize: vi.fn(actual.useContentSize)
  }
})

vi.mock('@/utils/i18n', () => ({
  useI18n: () => ({
    lang: ref('zh' as const),
    t: (msg: { zh?: string; en?: string }) => msg.zh ?? msg.en ?? ''
  })
}))

vi.mock('@/utils/exception', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/exception')>()
  return {
    ...actual,
    useMessageHandle: (fn: (...args: unknown[]) => Promise<unknown>) => ({
      fn,
      isLoading: ref(false)
    })
  }
})

vi.mock('@/utils/player-registry', () => ({
  registerPlayer: (...args: unknown[]) => {
    mockRegisterPlayer(...args)
    return {
      onStart: vi.fn(),
      onStopped: vi.fn()
    }
  }
}))

vi.mock('@/models/game/sound', () => ({
  Sound: {
    create: (...args: unknown[]) => mockCreateSound(...args)
  }
}))

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui')>()
  const UIModalStub = defineComponent({
    props: { visible: Boolean },
    emits: ['update:visible'],
    setup(props, { slots }) {
      return () => (props.visible ? h('div', { 'data-test': 'modal' }, slots.default?.()) : null)
    }
  })

  const UIDropdownStub = defineComponent({
    props: {
      visible: Boolean,
      disabled: Boolean,
      trigger: { type: String, default: 'click' },
      placement: { type: String, default: 'bottom' }
    },
    emits: ['update:visible'],
    setup(props, { slots, emit }) {
      return () =>
        h('div', { 'data-test': 'ui-dropdown', 'data-open': String(props.visible) }, [
          h(
            'div',
            {
              'data-test': 'dropdown-trigger-wrap',
              onClick: () => {
                if (!props.disabled) emit('update:visible', !props.visible)
              }
            },
            slots.trigger?.()
          ),
          props.visible ? h('div', { 'data-test': 'dropdown-panel' }, slots.default?.()) : null
        ])
    }
  })

  const UITooltipStub = defineComponent({
    props: { visible: Boolean },
    emits: ['update:visible'],
    setup(_props, { slots }) {
      return () => h('div', { 'data-test': 'ui-tooltip' }, slots.trigger?.())
    }
  })

  return {
    ...actual,
    UIModal: UIModalStub,
    UIDropdown: UIDropdownStub,
    UITooltip: UITooltipStub,
    UICornerIcon: defineComponent({
      props: { type: { type: String, default: '' } },
      setup(props) {
        return () => h('span', { 'data-test': 'corner-icon', 'data-type': props.type })
      }
    }),
    UIIcon: defineComponent({
      props: { type: { type: String, default: '' } },
      setup(props) {
        return () => h('span', { 'data-test': 'icon', 'data-type': props.type })
      }
    }),
    useConfirmDialog: () => mockConfirm,
    useUIVariables: () => ({
      color: {
        primary: { main: '#0bc0cf' }
      }
    })
  }
})

vi.mock('@/components/editor/game/common/PlayControl.vue', () => ({
  default: defineComponent({
    props: {
      playing: { type: Object, default: null },
      loading: Boolean,
      size: { type: String, default: 'medium' },
      progressInterval: { type: Number, default: 0.2 },
      playHandler: { type: Function, required: true }
    },
    emits: ['stop'],
    setup(props, { emit }) {
      return () =>
        h(
          'button',
          {
            type: 'button',
            'data-test': 'play-control',
            'data-size': props.size,
            onClick: (e: MouseEvent) => {
              e.stopPropagation()
              if (props.playing != null) emit('stop')
              else (props.playHandler as () => void)()
            }
          },
          props.playing != null ? 'stop' : 'play'
        )
    }
  })
}))

vi.mock('../common/SettingsInput.vue', () => {
  const settingsInputCtxKey = Symbol('settingsInputCtxKey')
  return {
    settingsInputCtxKey,
    default: defineComponent({
      props: {
        description: { type: String, required: true },
        placeholder: { type: String, default: undefined },
        disabled: Boolean,
        enrichable: { type: Boolean, default: true },
        enriching: Boolean
      },
      emits: ['update:description', 'enrich'],
      setup(props, { slots, emit }) {
        return () =>
          h(
            'div',
            {
              'data-test': 'settings-input',
              'data-enrichable': String(props.enrichable)
            },
            [
              h('textarea', {
                value: props.description,
                placeholder: props.placeholder,
                disabled: props.disabled,
                onInput: (e: Event) => emit('update:description', (e.target as HTMLTextAreaElement).value)
              }),
              props.enrichable
                ? h(
                    'button',
                    {
                      type: 'button',
                      'data-test': 'inline-enrich',
                      disabled: props.enriching || props.disabled,
                      onClick: () => emit('enrich')
                    },
                    '丰富细节'
                  )
                : null,
              h('div', { 'data-test': 'extra-slot' }, slots.extra?.()),
              slots.submit?.()
            ]
          )
      }
    })
  }
})

function makeSample(seconds = 3, mimeType = 'audio/mpeg'): SoundSample {
  return {
    blob: new Blob(['mp3'], { type: mimeType }),
    seconds
  }
}

function mountSoundModal(project: GameProject | null = null, initialMode: SoundGenMode = 'sound') {
  return mount(SoundGenModal, {
    props: { visible: true, project, initialMode },
    global: {
      mocks: {
        $t: (msg: { zh?: string; en?: string }) => msg.zh ?? msg.en ?? ''
      },
      directives: {
        radar: () => undefined
      }
    }
  })
}

function mountSpeechModal(project: GameProject | null = null) {
  return mountSoundModal(project, 'speech')
}

describe('SoundDotLoading', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('centers an 11x11 dot-matrix field on 140x140 square cards and cleans up animation frames on hide', async () => {
    vi.mocked(useContentSize).mockReturnValue(ref({ width: 140, height: 140 }))
    const media = Object.assign(new EventTarget(), { matches: false })
    const requestFrame = vi.fn().mockReturnValue(42)
    const cancelFrame = vi.fn()
    vi.stubGlobal('matchMedia', () => media)
    vi.stubGlobal('requestAnimationFrame', requestFrame)
    vi.stubGlobal('cancelAnimationFrame', cancelFrame)

    const context = {
      scale: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
      globalAlpha: 1
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)

    const wrapper = mount(SoundDotLoading, {
      props: { visible: true },
      global: { stubs: { Transition: false } }
    })
    // Wait for canvas ref and content size watcher to draw the initial frame.
    await nextTick()

    const xs = context.arc.mock.calls.map(([x]) => x as number)
    const ys = context.arc.mock.calls.map(([, y]) => y as number)
    expect(xs).toHaveLength(11 * 11)
    expect(new Set(xs).size).toBe(11)
    expect(new Set(ys).size).toBe(11)
    expect(Math.min(...xs) + Math.max(...xs)).toBe(140)
    expect(Math.min(...ys) + Math.max(...ys)).toBe(140)
    expect(requestFrame).toHaveBeenCalledOnce()

    await wrapper.setProps({ visible: false })
    // Wait for Transition v-if teardown to trigger watcher cleanup.
    await nextTick()
    expect(cancelFrame).toHaveBeenCalledWith(42)
    wrapper.unmount()
  })

  it('renders a static dot field without scheduling animation frames under prefers-reduced-motion', async () => {
    vi.mocked(useContentSize).mockReturnValue(ref({ width: 140, height: 140 }))
    const media = Object.assign(new EventTarget(), { matches: true })
    const requestFrame = vi.fn().mockReturnValue(1)
    vi.stubGlobal('matchMedia', () => media)
    vi.stubGlobal('requestAnimationFrame', requestFrame)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const context = {
      scale: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillStyle: '',
      globalAlpha: 1
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)

    const wrapper = mount(SoundDotLoading, { props: { visible: true } })
    // Wait for canvas ref and content size watcher to draw the static frame.
    await nextTick()

    expect(context.fill).toHaveBeenCalledTimes(11 * 11)
    expect(requestFrame).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('SoundTakeCard', () => {
  it('renders SoundDotLoading while generating and transitions to UISoundItem with large PlayControl and static duration', async () => {
    const wrapper = mount(SoundTakeCard, {
      props: {
        name: '拾取金币 1',
        sample: null,
        play: vi.fn().mockResolvedValue(undefined)
      },
      global: {
        directives: { radar: () => undefined }
      }
    })

    expect(wrapper.classes()).toContain('ui-block-item-large')
    expect(wrapper.find('.sound-dot-loading').exists()).toBe(true)
    expect(wrapper.find('[data-test="play-control"]').exists()).toBe(false)
    expect(wrapper.attributes('role')).toBeUndefined()

    await wrapper.setProps({ sample: makeSample(15) })

    expect(wrapper.find('.sound-dot-loading').exists()).toBe(false)
    expect(wrapper.get('[data-test="play-control"]').attributes('data-size')).toBe('large')
    expect(wrapper.attributes('role')).toBe('button')
    expect(wrapper.text()).toContain('拾取金币 1')
    expect(wrapper.text()).toContain('15.0s')

    await wrapper.setProps({ playing: true, progress: 0.4, active: true })
    expect(wrapper.text()).toContain('15.0s')
    expect(wrapper.text()).not.toContain('0:06')
    expect(wrapper.find('[data-test="corner-icon"]').attributes('data-type')).toBe('check')
  })
})

describe('SoundGenModal (Sound & Music mode)', () => {
  let audioInstances: Array<{
    play: ReturnType<typeof vi.fn>
    pause: ReturnType<typeof vi.fn>
    paused: boolean
    ended: boolean
    currentTime: number
    duration: number
    ontimeupdate: (() => void) | null
    onended: (() => void) | null
  }> = []

  beforeEach(() => {
    vi.useFakeTimers()
    audioInstances = []
    mockGenerateSoundSamples.mockReset()
    mockGenerateSpeechSample.mockReset()
    mockEnrichSoundSettings.mockReset()
    mockConfirm.mockReset()
    mockCreateSound.mockReset()
    mockRegisterPlayer.mockReset()
    mockListAssets.mockReset()
    mockAsset2Sound.mockReset()
    mockListAssets.mockResolvedValue({ total: 0, data: [] })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-audio')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.stubGlobal(
      'Audio',
      vi.fn(function () {
        const instance = {
          play: vi.fn().mockResolvedValue(undefined),
          pause: vi.fn(),
          paused: false,
          ended: false,
          currentTime: 0,
          duration: 3,
          ontimeupdate: null,
          onended: null
        }
        audioInstances.push(instance)
        return instance
      })
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('auto-enriches prompt on first submit click, generates 4 takes on second click, and adopts selected take', async () => {
    mockEnrichSoundSettings.mockResolvedValue({
      name: '拾取金币',
      description: '清脆明亮的金属碰撞叮咚声，带有轻快上扬尾音，时长约1.2秒。'
    })

    let finishGeneration: (() => void) | null = null
    mockGenerateSoundSamples.mockImplementation(
      (
        _settings: unknown,
        count: number,
        _signal: AbortSignal,
        onSampleReady?: (index: number, sample: SoundSample) => void
      ) =>
        new Promise<SoundSample[]>((resolve) => {
          finishGeneration = () => {
            const takes = Array.from({ length: count }, () => makeSample(1.2))
            takes.forEach((sample, idx) => onSampleReady?.(idx, sample))
            resolve(takes)
          }
        })
    )

    const fakeProject = {
      sounds: [{ name: '拾取金币 2' }]
    } as unknown as GameProject
    const fakeSound = { id: 'sound-1', name: '拾取金币 3' }
    mockCreateSound.mockResolvedValue(fakeSound)

    const wrapper = mountSoundModal(fakeProject)
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('true')
    expect(wrapper.findAll('[data-test="ui-dropdown"]')).toHaveLength(2)

    await wrapper.get('textarea').setValue('吃金币的声音')
    await flushPromises()

    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundSamples).not.toHaveBeenCalled()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe(
      '清脆明亮的金属碰撞叮咚声，带有轻快上扬尾音，时长约1.2秒。'
    )

    await submitBtn.trigger('click')
    await flushPromises()

    expect(wrapper.findAllComponents(SoundTakeCard)).toHaveLength(4)
    expect(wrapper.findAll('.sound-dot-loading')).toHaveLength(4)
    expect(wrapper.text()).toContain('正在生成声音...')

    finishGeneration!()
    await vi.runAllTimersAsync()
    await flushPromises()

    expect(mockGenerateSoundSamples).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundSamples.mock.calls[0][0]).toEqual({
      name: '拾取金币',
      category: 'unspecified',
      description: '清脆明亮的金属碰撞叮咚声，带有轻快上扬尾音，时长约1.2秒。'
    })

    const cards = wrapper.findAllComponents(SoundTakeCard)
    expect(cards.map((c) => c.props('name'))).toEqual(['拾取金币 1', '拾取金币 2', '拾取金币 3', '拾取金币 4'])

    await cards[1].trigger('click')
    await flushPromises()

    // Playing via PlayControl does not alter card selection
    await cards[0].get('[data-test="play-control"]').trigger('click')
    await flushPromises()
    expect(audioInstances).toHaveLength(1)
    expect(cards[1].props('active')).toBe(true)

    const useBtn = wrapper.findAll('button').find((b) => b.text() === '采用')!
    await useBtn.trigger('click')
    await flushPromises()

    expect(mockCreateSound).toHaveBeenCalledTimes(1)
    expect(mockCreateSound.mock.calls[0][0]).toBe('拾取金币 3')
    expect(wrapper.emitted('resolved')).toEqual([[fakeSound]])
  })

  it('generates immediately on first submit click when user already clicked inline enrich', async () => {
    mockEnrichSoundSettings.mockResolvedValue({
      name: '森林风声',
      description: '轻柔吹拂树叶的森林环境风声，夹杂远处清脆鸟鸣，时长约8秒。'
    })
    mockGenerateSoundSamples.mockResolvedValue([makeSample(8), makeSample(8), makeSample(8), makeSample(8)])

    const wrapper = mountSoundModal()
    await wrapper.get('textarea').setValue('森林风声')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)

    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundSamples).toHaveBeenCalledTimes(1)
  })

  it('closes immediately when untouched, and confirms + aborts when closing with unsaved work', async () => {
    const emptyWrapper = mountSoundModal()
    await emptyWrapper.get('.close').trigger('click')
    await flushPromises()
    expect(mockConfirm).not.toHaveBeenCalled()
    expect(emptyWrapper.emitted('cancelled')).toEqual([[]])

    let aborted = false
    mockConfirm.mockResolvedValue(undefined)
    mockEnrichSoundSettings.mockResolvedValue({ name: '爆炸音效', description: '低沉有力的爆炸声' })
    mockGenerateSoundSamples.mockImplementation(
      (_settings: unknown, _count: number, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
    )

    const wrapper = mountSoundModal()
    await wrapper.get('textarea').setValue('爆炸')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()
    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    await wrapper.get('.close').trigger('click')
    await flushPromises()

    expect(mockConfirm).toHaveBeenCalledTimes(1)
    expect(aborted).toBe(true)
    expect(wrapper.emitted('cancelled')).toEqual([[]])
  })

  it('switches between Sound & Music and Voiceover modes while preserving each mode draft', async () => {
    const wrapper = mountSoundModal()

    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((tab) => tab.text())).toEqual(['音效 / 音乐', '角色配音'])
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('true')
    expect(wrapper.findAll('[data-test="ui-dropdown"]')).toHaveLength(2)

    await wrapper.get('textarea').setValue('清脆的魔法跳跃声')

    await tabs[1].trigger('click')
    await flushPromises()
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('false')
    expect(wrapper.findAll('[data-test="ui-dropdown"]')).toHaveLength(3)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('')

    await wrapper.get('textarea').setValue('出发吧，去森林探险！')

    await tabs[0].trigger('click')
    await flushPromises()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('清脆的魔法跳跃声')

    await tabs[1].trigger('click')
    await flushPromises()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('出发吧，去森林探险！')
  })

  it('confirms before switching tabs when generated results or in-flight generation exist', async () => {
    let soundAborted = false
    mockGenerateSoundSamples.mockImplementation(
      (_settings: unknown, _count: number, signal: AbortSignal) =>
        new Promise<SoundSample[]>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            soundAborted = true
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
    )
    mockGenerateSpeechSample.mockResolvedValue({ ...makeSample(2.4), peaks: [0.3, 0.8, 0.4] })

    const wrapper = mountSpeechModal()
    const tabs = wrapper.findAll('[role="tab"]')

    await wrapper.get('textarea').setValue('前方发现宝箱！')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(SpeechResultCard).exists()).toBe(true)

    // Cancelling confirmation stays on Voiceover tab and keeps the generated clip
    mockConfirm.mockRejectedValueOnce(new Cancelled())
    await tabs[0].trigger('click')
    await flushPromises()
    expect(mockConfirm).toHaveBeenCalledTimes(1)
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    expect(wrapper.findComponent(SpeechResultCard).exists()).toBe(true)

    // Confirming clears the Voiceover result while preserving the speech draft
    mockConfirm.mockResolvedValueOnce(undefined)
    await tabs[0].trigger('click')
    await flushPromises()
    expect(mockConfirm).toHaveBeenCalledTimes(2)
    expect(tabs[0].attributes('aria-selected')).toBe('true')

    // Start in-flight sound generation, then confirm switching back -> aborts sound request and clears results
    mockEnrichSoundSettings.mockResolvedValue({ name: '魔法跳跃', description: '清脆的魔法跳跃声' })
    await wrapper.get('textarea').setValue('魔法跳跃')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.findAllComponents(SoundTakeCard)).toHaveLength(4)

    mockConfirm.mockResolvedValueOnce(undefined)
    await tabs[1].trigger('click')
    await flushPromises()
    expect(mockConfirm).toHaveBeenCalledTimes(3)
    expect(soundAborted).toBe(true)
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    expect(wrapper.findComponent(SpeechResultCard).exists()).toBe(false)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('前方发现宝箱！')

    // Switching back to Sound & Music without results needs no confirmation
    await tabs[0].trigger('click')
    await flushPromises()
    expect(mockConfirm).toHaveBeenCalledTimes(3)
    expect(wrapper.findAllComponents(SoundTakeCard)).toHaveLength(0)
  })

  it('adapts duration presets by type and sends duration in integer milliseconds', async () => {
    mockEnrichSoundSettings.mockResolvedValue({
      name: '森林探险配乐',
      description: '欢快的森林探险器乐配乐，长笛与拨弦轻快交织。'
    })
    mockGenerateSoundSamples.mockResolvedValue([makeSample(5), makeSample(5), makeSample(5), makeSample(5)])

    const wrapper = mountSoundModal()
    const dropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    expect(dropdowns).toHaveLength(2)

    const typeTrigger = dropdowns[0].get('[data-test="dropdown-trigger-wrap"] button')
    const durationTrigger = dropdowns[1].get('[data-test="dropdown-trigger-wrap"] button')
    expect(typeTrigger.text()).toBe('类型：自动')
    expect(durationTrigger.text()).toBe('时长：自动')

    // Select 背景音乐 -> duration presets adapt to 10s / 20s / 30s
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '背景音乐')!
      .trigger('click')
    await flushPromises()
    expect(typeTrigger.text()).toBe('类型：背景音乐')

    await dropdowns[1].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    expect(dropdowns[1].text()).toContain('30s')
    expect(dropdowns[1].text()).not.toContain('2s')
    await dropdowns[1]
      .findAll('button')
      .find((b) => b.text() === '30s')!
      .trigger('click')
    await flushPromises()
    expect(durationTrigger.text()).toBe('时长：30s')

    // Switching to 音效 resets incompatible 30s back to 时长：自动
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '音效')!
      .trigger('click')
    await flushPromises()
    expect(typeTrigger.text()).toBe('类型：音效')
    expect(durationTrigger.text()).toBe('时长：自动')

    // Pick 5s for 音效 and verify 5000 ms is forwarded to API
    await dropdowns[1].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    expect(dropdowns[1].text()).toContain('2s')
    expect(dropdowns[1].text()).toContain('10s')
    expect(dropdowns[1].text()).not.toContain('30s')
    await dropdowns[1]
      .findAll('button')
      .find((b) => b.text() === '5s')!
      .trigger('click')
    await flushPromises()
    expect(durationTrigger.text()).toBe('时长：5s')

    await wrapper.get('textarea').setValue('森林魔法爆发')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockGenerateSoundSamples).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundSamples.mock.calls[0][0]).toEqual({
      name: '森林探险配乐',
      category: 'effect',
      description: '欢快的森林探险器乐配乐，长笛与拨弦轻快交织。',
      duration: 5000
    })
  })

  it('searches the sound asset library first in Sound & Music mode and lets users adopt a matched asset directly', async () => {
    const matchedAsset = {
      id: 'asset-sound-1',
      owner: 'curator',
      displayName: 'JumpCoin',
      type: 'sound',
      description: 'Crisp coin pickup sound',
      extraSettings: {},
      files: {},
      filesHash: 'hash-1',
      visibility: 'public'
    }
    const adoptedSound = { id: 'sound-from-lib', name: 'JumpCoin' }
    mockListAssets.mockResolvedValue({ total: 1, data: [matchedAsset] })
    mockAsset2Sound.mockResolvedValue(adoptedSound)

    const wrapper = mountSoundModal()
    await wrapper.get('textarea').setValue('jump')
    await vi.advanceTimersByTimeAsync(500)
    await flushPromises()

    expect(mockListAssets).toHaveBeenCalledWith(
      {
        keyword: 'jump',
        type: 'sound',
        pageSize: 4,
        pageIndex: 1,
        visibility: 'public'
      },
      expect.any(AbortSignal)
    )

    const items = wrapper.findAll('[data-test="library-sound-item"]')
    expect(items).toHaveLength(1)
    expect(items[0].text()).toBe('JumpCoin')
    expect(wrapper.text()).toContain('素材库中已有相关的声音')

    const useButtonBefore = wrapper.findAll('button').find((b) => b.text() === '采用')!
    expect(useButtonBefore.attributes('disabled')).toBeDefined()

    await items[0].trigger('click')
    await flushPromises()
    expect(items[0].attributes('data-selected')).toBe('true')

    const useButtonAfter = wrapper.findAll('button').find((b) => b.text() === '采用')!
    expect(useButtonAfter.attributes('disabled')).toBeUndefined()
    await useButtonAfter.trigger('click')
    await flushPromises()

    expect(mockAsset2Sound).toHaveBeenCalledWith(matchedAsset)
    expect(wrapper.emitted('resolved')).toEqual([[adoptedSound]])
  })

  it('syncs sound type and resets incompatible duration when enrichment corrects a mismatched option', async () => {
    mockEnrichSoundSettings
      .mockResolvedValueOnce({
        name: '森林探险',
        description: '欢快的森林探险器乐配乐，长笛与拨弦轻快交织。',
        category: 'music'
      })
      .mockResolvedValueOnce({
        name: '拾取金币',
        description: '清脆明亮的金属金币叮当声，起音利落收尾干净。',
        category: 'effect'
      })
    mockGenerateSoundSamples.mockImplementation(
      async (
        _settings: unknown,
        count: number,
        _signal: AbortSignal,
        onReady?: (i: number, s: SoundSample) => void
      ) => {
        const samples = Array.from({ length: count }, () => makeSample(3))
        samples.forEach((sample, idx) => onReady?.(idx, sample))
        return samples
      }
    )

    const wrapper = mountSoundModal()
    const dropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    const typeTrigger = dropdowns[0].get('[data-test="dropdown-trigger-wrap"]')
    const durationTrigger = dropdowns[1].get('[data-test="dropdown-trigger-wrap"]')

    await typeTrigger.trigger('click')
    await flushPromises()
    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '音效')!
      .trigger('click')
    await flushPromises()
    await durationTrigger.trigger('click')
    await flushPromises()
    await dropdowns[1]
      .findAll('button')
      .find((b) => b.text() === '2s')!
      .trigger('click')
    await flushPromises()
    expect(typeTrigger.text()).toBe('类型：音效')
    expect(durationTrigger.text()).toBe('时长：2s')

    await wrapper.get('textarea').setValue('欢快的森林冒险背景音乐')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenNthCalledWith(
      1,
      '欢快的森林冒险背景音乐',
      { description: '欢快的森林冒险背景音乐', category: 'effect', duration: 2000 },
      undefined,
      'zh',
      expect.any(AbortSignal)
    )
    expect(typeTrigger.text()).toBe('类型：背景音乐')
    expect(durationTrigger.text()).toBe('时长：自动')

    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()
    expect(mockGenerateSoundSamples).toHaveBeenLastCalledWith(
      {
        name: '森林探险',
        category: 'music',
        description: '欢快的森林探险器乐配乐，长笛与拨弦轻快交织。'
      },
      4,
      expect.any(AbortSignal),
      expect.any(Function)
    )

    await durationTrigger.trigger('click')
    await flushPromises()
    await dropdowns[1]
      .findAll('button')
      .find((b) => b.text() === '30s')!
      .trigger('click')
    await flushPromises()
    expect(durationTrigger.text()).toBe('时长：30s')

    await wrapper.get('textarea').setValue('清脆的金币掉落音效')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenNthCalledWith(
      2,
      '清脆的金币掉落音效',
      { name: '森林探险', description: '清脆的金币掉落音效', category: 'music', duration: 30000 },
      undefined,
      'zh',
      expect.any(AbortSignal)
    )
    expect(typeTrigger.text()).toBe('类型：音效')
    expect(durationTrigger.text()).toBe('时长：自动')
  })

  it('snapshots sound take names & metadata, reconciles partial backend counts, and avoids stacked close confirms', async () => {
    mockEnrichSoundSettings.mockResolvedValue({
      name: '魔法跳跃',
      category: 'effect',
      description: '清脆的魔法跳跃音效'
    })
    mockGenerateSoundSamples.mockImplementation(
      async (
        _settings: unknown,
        _count: number,
        _signal: AbortSignal,
        onReady?: (i: number, s: SoundSample) => void
      ) => {
        const samples = [makeSample(2.1), makeSample(2.4)]
        samples.forEach((sample, index) => onReady?.(index, sample))
        return samples
      }
    )
    const fakeSound = { id: 'sound-snap', name: '魔法跳跃 1' }
    mockCreateSound.mockResolvedValue(fakeSound)

    let resolveConfirm!: () => void
    mockConfirm.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve
        })
    )

    const wrapper = mountSoundModal()
    await wrapper.get('textarea').setValue('魔法跳跃')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    await wrapper
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()

    // Reconciles 4 placeholder slots down to the 2 samples returned by backend without lingering spinners
    const cards = wrapper.findAllComponents(SoundTakeCard)
    expect(cards).toHaveLength(2)
    expect(cards.every((c) => c.props('sample') != null)).toBe(true)

    // Editing the prompt after generating does not rename existing take cards or alter adopted metadata
    await wrapper.get('textarea').setValue('完全不同的草稿')
    await flushPromises()
    expect(cards[0].props('name')).toBe('魔法跳跃 1')

    // Triggering close twice while confirm dialog is pending only opens one confirm dialog
    await wrapper.get('.close').trigger('click')
    await wrapper.get('.close').trigger('click')
    await flushPromises()
    expect(mockConfirm).toHaveBeenCalledTimes(1)
    resolveConfirm()
    await flushPromises()

    // Re-mount and verify adopt preserves snapshotted name and assetMetadata
    const wrapper2 = mountSoundModal()
    await wrapper2.get('textarea').setValue('魔法跳跃')
    await wrapper2.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()
    await wrapper2
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()
    await wrapper2.get('textarea').setValue('临时修改的文案')
    await flushPromises()

    await wrapper2.findAllComponents(SoundTakeCard)[0].trigger('click')
    await wrapper2
      .findAll('button')
      .find((b) => b.text() === '采用')!
      .trigger('click')
    await flushPromises()

    expect(mockCreateSound).toHaveBeenCalledTimes(1)
    expect(mockCreateSound.mock.calls[0][0]).toBe('魔法跳跃 1')
    expect(mockCreateSound.mock.calls[0][2]).toEqual({
      assetMetadata: {
        description: '清脆的魔法跳跃音效',
        extraSettings: { category: 'effect' }
      }
    })
  })
})

describe('SoundGenModal (Voiceover mode)', () => {
  let audioInstances: Array<{
    play: ReturnType<typeof vi.fn>
    pause: ReturnType<typeof vi.fn>
    paused: boolean
    ended: boolean
    currentTime: number
    duration: number
    ontimeupdate: (() => void) | null
    onended: (() => void) | null
  }> = []

  beforeEach(() => {
    vi.useFakeTimers()
    audioInstances = []
    mockGenerateSoundSamples.mockReset()
    mockGenerateSpeechSample.mockReset()
    mockEnrichSoundSettings.mockReset()
    mockGetVoicePreview.mockReset()
    mockConfirm.mockReset()
    mockCreateSound.mockReset()
    mockRegisterPlayer.mockReset()
    mockListAssets.mockReset()
    mockAsset2Sound.mockReset()
    mockListAssets.mockResolvedValue({ total: 0, data: [] })
    mockGetVoicePreview.mockResolvedValue({
      blob: new Blob(['preview'], { type: 'audio/mpeg' }),
      seconds: 3.8
    })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-audio')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.stubGlobal(
      'Audio',
      vi.fn(function () {
        const instance = {
          play: vi.fn().mockResolvedValue(undefined),
          pause: vi.fn(),
          paused: false,
          ended: false,
          currentTime: 0,
          duration: 3.8,
          ontimeupdate: null,
          onended: null
        }
        audioInstances.push(instance)
        return instance
      })
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('renders cascaded voice selector with preview and generates a single waveform track ready to adopt', async () => {
    mockGenerateSpeechSample.mockResolvedValue({ ...makeSample(3.2), peaks: [0.2, 0.8, 0.5, 0.9] })

    const fakeSound = { id: 'speech-1', name: '勇敢的小松鼠 软糯女童' }
    mockCreateSound.mockResolvedValue(fakeSound)

    const wrapper = mountSpeechModal()
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('false')

    const dropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    expect(dropdowns).toHaveLength(3)

    const voiceTrigger = dropdowns[0].get('[data-test="dropdown-trigger-wrap"] button')
    const toneTrigger = dropdowns[1].get('[data-test="dropdown-trigger-wrap"] button')
    const speedTrigger = dropdowns[2].get('[data-test="dropdown-trigger-wrap"] button')
    expect(voiceTrigger.text()).toBe('音色：温柔女声')
    expect(toneTrigger.text()).toBe('语气：自动')
    expect(speedTrigger.text()).toBe('语速：1.0x 正常')

    // Open cascaded voice selector -> switch category to 童声 -> preview & pick 软糯女童
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    expect(dropdowns[0].find('[data-test="dropdown-panel"]').exists()).toBe(true)
    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '童声')!
      .trigger('click')
    await flushPromises()
    expect(dropdowns[0].find('[data-test="dropdown-panel"]').exists()).toBe(true)

    const previewButtons = dropdowns[0].findAll('[data-test="play-control"]')
    expect(previewButtons).toHaveLength(4)
    await previewButtons[1].trigger('click')
    await flushPromises()
    expect(mockGetVoicePreview).toHaveBeenCalledWith('sweet-child')

    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '软糯女童')!
      .trigger('click')
    await flushPromises()
    expect(dropdowns[0].find('[data-test="dropdown-panel"]').exists()).toBe(false)
    expect(voiceTrigger.text()).toBe('音色：软糯女童')

    await dropdowns[1].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    await dropdowns[1]
      .findAll('button')
      .find((b) => b.text() === '喜悦')!
      .trigger('click')
    await flushPromises()
    expect(toneTrigger.text()).toBe('语气：喜悦')

    await dropdowns[2].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    await dropdowns[2]
      .findAll('button')
      .find((b) => b.text() === '1.25x 较快')!
      .trigger('click')
    await flushPromises()
    expect(speedTrigger.text()).toBe('语速：1.25x 较快')

    await wrapper.get('textarea').setValue('勇敢的小松鼠，准备好一起去森林里寻找宝藏了吗？')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()

    expect(mockGenerateSpeechSample).toHaveBeenCalledTimes(1)
    expect(mockGenerateSpeechSample.mock.calls[0][0]).toEqual({
      category: 'speech',
      text: '勇敢的小松鼠，准备好一起去森林里寻找宝藏了吗？',
      voice: 'sweet-child',
      speed: 1.25,
      tone: 'happy'
    })

    const resultCard = wrapper.findComponent(SpeechResultCard)
    expect(resultCard.exists()).toBe(true)
    expect(resultCard.props('name')).toBe('勇敢的小松鼠')
    expect(resultCard.findComponent(SoundWaveform).exists()).toBe(true)

    // Changing voice selector afterward does not alter the generated clip's voice snapshot on adopt
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '男声')!
      .trigger('click')
    await flushPromises()
    await dropdowns[0]
      .findAll('button')
      .find((b) => b.text() === '磁性男声')!
      .trigger('click')
    await flushPromises()
    expect(voiceTrigger.text()).toBe('音色：磁性男声')

    const useBtn = wrapper.findAll('button').find((b) => b.text() === '采用')!
    expect(useBtn.attributes('disabled')).toBeUndefined()
    await useBtn.trigger('click')
    await flushPromises()

    expect(mockCreateSound).toHaveBeenCalledTimes(1)
    expect(mockCreateSound.mock.calls[0][0]).toBe('勇敢的小松鼠 软糯女童')
    expect(wrapper.emitted('resolved')).toEqual([[fakeSound]])
  })

  it('omits tone from speech generation settings when tone is auto and sends required speech category', async () => {
    mockGenerateSpeechSample.mockResolvedValue(makeSample(3))

    const wrapper = mountSpeechModal()
    await wrapper.get('textarea').setValue('你好，欢迎来到森林探险！')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()

    expect(mockGenerateSpeechSample).toHaveBeenCalledTimes(1)
    expect(mockGenerateSpeechSample.mock.calls[0][0]).toEqual({
      category: 'speech',
      text: '你好，欢迎来到森林探险！',
      voice: 'gentle-female',
      speed: 1
    })
  })

  it('positions the voiceover playhead on waveform seek without auto-playing, then starts from that offset on Play', async () => {
    mockGenerateSpeechSample.mockResolvedValue({ ...makeSample(3.8), peaks: [0.2, 0.7, 0.5, 0.9] })

    const wrapper = mountSpeechModal()
    await wrapper.get('textarea').setValue('准备出发啦！')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '生成')!
      .trigger('click')
    await flushPromises()

    const resultCard = wrapper.findComponent(SpeechResultCard)
    const waveform = resultCard.findComponent(SoundWaveform)

    waveform.vm.$emit('seek', 0.5)
    await flushPromises()
    expect(audioInstances).toHaveLength(0)
    expect(resultCard.props('playing')).toBe(false)
    expect(resultCard.props('progress')).toBe(0.5)

    await resultCard.get('[data-test="play-control"]').trigger('click')
    await flushPromises()
    expect(audioInstances).toHaveLength(1)
    expect(audioInstances[0].play).toHaveBeenCalledTimes(1)
    expect(audioInstances[0].currentTime).toBeCloseTo(1.9, 1)

    waveform.vm.$emit('seek', 0.25)
    await flushPromises()
    expect(audioInstances).toHaveLength(1)
    expect(audioInstances[0].currentTime).toBeCloseTo(0.95, 2)
  })

  it('ignores stale voice preview fetches that resolve after the voice dropdown closes', async () => {
    let resolvePreview!: (sample: SoundSample) => void
    mockGetVoicePreview.mockImplementation(
      () =>
        new Promise<SoundSample>((resolve) => {
          resolvePreview = resolve
        })
    )

    const wrapper = mountSpeechModal()
    const voiceDropdown = wrapper.findAll('[data-test="ui-dropdown"]')[0]
    await voiceDropdown.get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()

    // Start loading a preview, then close the dropdown before the fetch finishes
    await voiceDropdown.findAll('[data-test="play-control"]')[0].trigger('click')
    await flushPromises()
    await voiceDropdown.get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()

    resolvePreview(makeSample(3.2))
    await flushPromises()

    expect(audioInstances).toHaveLength(0)
  })
})
