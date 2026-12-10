import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useContentSize } from '@/utils/dom'
import type { SpxProject } from '@/models/spx/project'
import SoundDotLoading from './SoundDotLoading.vue'
import SoundGenModal, { type SoundGenMode } from './SoundGenModal.vue'
import SoundTakeCard from './SoundTakeCard.vue'
import type { Sample } from './samples'

const mockGenerateSoundTakes = vi.fn()
const mockGetVoicePreview = vi.fn()
const mockEnrichDemoSoundSettings = vi.fn()
const mockEnrichSoundSettings = vi.fn()
const mockConfirm = vi.fn()
const mockCreateSound = vi.fn()
const mockRegisterPlayer = vi.fn()

vi.mock('./samples', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./samples')>()
  return {
    ...actual,
    enrichDemoSoundSettings: (...args: Parameters<typeof actual.enrichDemoSoundSettings>) =>
      mockEnrichDemoSoundSettings(...args),
    generateSoundTakes: (...args: unknown[]) => mockGenerateSoundTakes(...args),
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

vi.mock('@/models/spx/gen/common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/models/spx/gen/common')>()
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

vi.mock('@/models/spx/sound', () => ({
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

vi.mock('@/components/editor/common/PlayControl.vue', () => ({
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

function makeSample(seconds = 3, mimeType = 'audio/mpeg'): Sample {
  return {
    blob: new Blob(['mp3'], { type: mimeType }),
    seconds
  }
}

function mountSoundModal(project: SpxProject | null = null, initialMode: SoundGenMode = 'sound') {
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

function mountSpeechModal(project: SpxProject | null = null) {
  return mountSoundModal(project, 'speech')
}

describe('SoundDotLoading', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('centers an 11×11 dot-matrix field on 140×140 square cards and cleans up animation frames on hide', async () => {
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

describe('SoundGenModal (AI Sound Generation)', () => {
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
    mockGenerateSoundTakes.mockReset()
    mockEnrichDemoSoundSettings.mockReset()
    mockEnrichSoundSettings.mockReset()
    mockConfirm.mockReset()
    mockCreateSound.mockReset()
    mockRegisterPlayer.mockReset()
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

  it('has no parameter selectors, auto-enriches prompt on first submit click, and generates 4 takes on second submit click', async () => {
    mockEnrichSoundSettings.mockResolvedValue({
      name: '拾取金币',
      description: '清脆明亮的金属碰撞叮咚声，带有轻快上扬尾音，时长约1.2秒。'
    })

    let finishGeneration: (() => void) | null = null
    mockGenerateSoundTakes.mockImplementation(
      (
        _settings: unknown,
        count: number,
        _signal: AbortSignal,
        onTakeReady?: (index: number, sample: Sample) => void
      ) =>
        new Promise<Sample[]>((resolve) => {
          finishGeneration = () => {
            const takes = Array.from({ length: count }, () => makeSample(1.2))
            takes.forEach((sample, idx) => onTakeReady?.(idx, sample))
            resolve(takes)
          }
        })
    )

    const fakeProject = {
      sounds: [{ name: '拾取金币 2' }]
    } as unknown as SpxProject
    const fakeSound = { id: 'sound-1', name: '拾取金币 3' }
    mockCreateSound.mockResolvedValue(fakeSound)

    const wrapper = mountSoundModal(fakeProject)
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('true')
    expect(wrapper.findAll('[data-test="ui-dropdown"]')).toHaveLength(2)

    await wrapper.get('textarea').setValue('吃金币的声音')
    await flushPromises()

    // First click on 生成 enriches prompt without starting generation
    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes).not.toHaveBeenCalled()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe(
      '清脆明亮的金属碰撞叮咚声，带有轻快上扬尾音，时长约1.2秒。'
    )

    // Second click on 生成 starts generating 4 takes
    await submitBtn.trigger('click')
    await flushPromises()

    expect(wrapper.findAllComponents(SoundTakeCard)).toHaveLength(4)
    expect(wrapper.findAll('.sound-dot-loading')).toHaveLength(4)
    expect(wrapper.text()).toContain('正在生成声音...')

    finishGeneration!()
    await vi.runAllTimersAsync()
    await flushPromises()

    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes.mock.calls[0][0]).toEqual({
      kind: 'sound',
      prompt: '清脆明亮的金属碰撞叮咚声，带有轻快上扬尾音，时长约1.2秒。'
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
    mockGenerateSoundTakes.mockResolvedValue([makeSample(8), makeSample(8), makeSample(8), makeSample(8)])

    const wrapper = mountSoundModal()
    await wrapper.get('textarea').setValue('森林风声')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)

    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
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
    mockGenerateSoundTakes.mockImplementation(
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
  it('switches between Sound & Music and Voiceover modes while preserving each mode draft and candidates', async () => {
    const wrapper = mountSoundModal()

    // Starts in Sound & Music mode
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((tab) => tab.text())).toEqual(['音效 / 音乐', '角色配音'])
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('true')
    expect(wrapper.findAll('[data-test="ui-dropdown"]')).toHaveLength(2)

    await wrapper.get('textarea').setValue('清脆的魔法跳跃声')
    expect(wrapper.text()).not.toContain('看起来你想为角色配音')

    // Switch to Voiceover mode
    await tabs[1].trigger('click')
    await flushPromises()
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('false')
    expect(wrapper.findAll('[data-test="ui-dropdown"]')).toHaveLength(3)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('')

    await wrapper.get('textarea').setValue('出发吧，去森林探险！')

    // Switch back to Sound & Music -> draft is preserved
    await tabs[0].trigger('click')
    await flushPromises()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('清脆的魔法跳跃声')

    // Switch back to Voiceover -> speech draft is preserved
    await tabs[1].trigger('click')
    await flushPromises()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('出发吧，去森林探险！')
  })

  it('detects character dialogue typed in Sound & Music mode and switches cleanly to Voiceover with extracted lines and inferred voice', async () => {
    const wrapper = mountSoundModal()

    // Normal sound/music prompts do not trigger the voiceover nudge
    await wrapper.get('textarea').setValue('欢快的森林探险背景音乐')
    await flushPromises()
    expect(wrapper.text()).not.toContain('切换为角色配音')

    // Typing spoken dialogue with speaker cues surfaces the gentle nudge
    await wrapper.get('textarea').setValue('小女孩开心地说：“出发吧，去森林深处寻宝！”')
    await flushPromises()
    expect(wrapper.text()).toContain('看起来你想为角色配音')

    const switchBtn = wrapper.findAll('button').find((b) => b.text() === '切换为角色配音')!
    await switchBtn.trigger('click')
    await flushPromises()

    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('出发吧，去森林深处寻宝！')
    const speechDropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    expect(speechDropdowns).toHaveLength(3)
    expect(speechDropdowns[0].get('[data-test="dropdown-trigger-wrap"] button').text()).toBe('人声：童声')
    expect(speechDropdowns[1].get('[data-test="dropdown-trigger-wrap"] button').text()).toBe('语气：喜悦')
  })
  it('provides Type and Duration selectors in Sound & Music mode, adapts duration presets by type, and forwards kind and duration', async () => {
    mockEnrichSoundSettings.mockResolvedValue({
      name: '森林探险配乐',
      description: '欢快的森林探险器乐配乐，长笛与拨弦轻快交织。'
    })
    mockGenerateSoundTakes.mockResolvedValue([makeSample(20), makeSample(20), makeSample(20), makeSample(20)])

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
    const musicBtn = dropdowns[0].findAll('button').find((b) => b.text() === '背景音乐')!
    await musicBtn.trigger('click')
    await flushPromises()
    expect(typeTrigger.text()).toBe('类型：背景音乐')

    await dropdowns[1].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    expect(dropdowns[1].text()).toContain('30s')
    expect(dropdowns[1].text()).not.toContain('2s')
    const dur30Btn = dropdowns[1].findAll('button').find((b) => b.text() === '30s')!
    await dur30Btn.trigger('click')
    await flushPromises()
    expect(durationTrigger.text()).toBe('时长：30s')

    // Switching to 音效 resets incompatible 30s back to 时长：自动
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    const effectBtn = dropdowns[0].findAll('button').find((b) => b.text() === '音效')!
    await effectBtn.trigger('click')
    await flushPromises()
    expect(typeTrigger.text()).toBe('类型：音效')
    expect(durationTrigger.text()).toBe('时长：自动')

    // Pick 5s for 音效 and generate
    await dropdowns[1].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    expect(dropdowns[1].text()).toContain('2s')
    expect(dropdowns[1].text()).toContain('10s')
    expect(dropdowns[1].text()).not.toContain('30s')
    const dur5Btn = dropdowns[1].findAll('button').find((b) => b.text() === '5s')!
    await dur5Btn.trigger('click')
    await flushPromises()
    expect(durationTrigger.text()).toBe('时长：5s')

    await wrapper.get('textarea').setValue('森林魔法爆发')
    await wrapper.get('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes.mock.calls[0][0]).toEqual({
      kind: 'effect',
      prompt: '欢快的森林探险器乐配乐，长笛与拨弦轻快交织。',
      duration: 5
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
    mockGenerateSoundTakes.mockReset()
    mockEnrichDemoSoundSettings.mockReset()
    mockEnrichSoundSettings.mockReset()
    mockGetVoicePreview.mockReset()
    mockConfirm.mockReset()
    mockCreateSound.mockReset()
    mockRegisterPlayer.mockReset()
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

  it('renders 3 flat selectors (voice, tone, speed), generates 4 concrete voices for the chosen category, and keeps card labels stable', async () => {
    mockGenerateSoundTakes.mockImplementation(
      (
        _settings: unknown,
        count: number,
        _signal: AbortSignal,
        onTakeReady?: (index: number, sample: Sample) => void
      ) => {
        const takes = Array.from({ length: count }, () => makeSample(3.2))
        takes.forEach((sample, idx) => onTakeReady?.(idx, sample))
        return Promise.resolve(takes)
      }
    )

    const fakeSound = { id: 'speech-1', name: '勇敢的小松鼠 软糯女童' }
    mockCreateSound.mockResolvedValue(fakeSound)

    const wrapper = mountSpeechModal()
    expect(wrapper.get('[data-test="settings-input"]').attributes('data-enrichable')).toBe('false')

    const dropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    expect(dropdowns).toHaveLength(3)

    // Triggers are pure text without leading SVG icons
    const voiceTrigger = dropdowns[0].get('[data-test="dropdown-trigger-wrap"] button')
    const toneTrigger = dropdowns[1].get('[data-test="dropdown-trigger-wrap"] button')
    const speedTrigger = dropdowns[2].get('[data-test="dropdown-trigger-wrap"] button')
    expect(voiceTrigger.text()).toBe('人声：女声')
    expect(voiceTrigger.find('svg').exists()).toBe(false)
    expect(toneTrigger.text()).toBe('语气：自动')
    expect(toneTrigger.find('svg').exists()).toBe(false)
    expect(speedTrigger.text()).toBe('语速：1.0x 正常')
    expect(speedTrigger.find('svg').exists()).toBe(false)

    // Pick 童声 from flat single-column dropdown
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    expect(dropdowns[0].find('[data-test="dropdown-panel"]').exists()).toBe(true)
    const childBtn = dropdowns[0].findAll('button').find((b) => b.text() === '童声')!
    await childBtn.trigger('click')
    await flushPromises()
    expect(dropdowns[0].find('[data-test="dropdown-panel"]').exists()).toBe(false)
    expect(voiceTrigger.text()).toBe('人声：童声')

    // Pick 喜悦 from flat tone dropdown
    await dropdowns[1].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    const happyBtn = dropdowns[1].findAll('button').find((b) => b.text() === '喜悦')!
    await happyBtn.trigger('click')
    await flushPromises()
    expect(dropdowns[1].find('[data-test="dropdown-panel"]').exists()).toBe(false)
    expect(toneTrigger.text()).toBe('语气：喜悦')

    // Pick 1.25x 较快 from speed dropdown
    await dropdowns[2].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    const fastSpeedBtn = dropdowns[2].findAll('button').find((b) => b.text() === '1.25x 较快')!
    await fastSpeedBtn.trigger('click')
    await flushPromises()
    expect(dropdowns[2].find('[data-test="dropdown-panel"]').exists()).toBe(false)
    expect(speedTrigger.text()).toBe('语速：1.25x 较快')

    // Enter lines and synthesize 4 voices in 童声 category with 喜悦 tone
    await wrapper.get('textarea').setValue('勇敢的小松鼠，准备好一起去森林里寻找宝藏了吗？')
    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes.mock.calls[0][0]).toEqual({
      kind: 'speech',
      prompt: '勇敢的小松鼠，准备好一起去森林里寻找宝藏了吗？',
      speed: 1.25,
      style: 'child',
      tone: 'happy'
    })

    const cards = wrapper.findAllComponents(SoundTakeCard)
    expect(cards.map((c) => c.props('name'))).toEqual(['天真男童', '软糯女童', '阳光男童', '顽皮少年'])

    // Changing voice selector before regenerating does not relabel already-generated cards
    await dropdowns[0].get('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await flushPromises()
    const maleBtn = dropdowns[0].findAll('button').find((b) => b.text() === '男声')!
    await maleBtn.trigger('click')
    await flushPromises()
    expect(voiceTrigger.text()).toBe('人声：男声')
    expect(cards.map((c) => c.props('name'))).toEqual(['天真男童', '软糯女童', '阳光男童', '顽皮少年'])

    await cards[1].trigger('click')
    await flushPromises()
    const useBtn = wrapper.findAll('button').find((b) => b.text() === '采用')!
    await useBtn.trigger('click')
    await flushPromises()

    expect(mockCreateSound).toHaveBeenCalledTimes(1)
    expect(mockCreateSound.mock.calls[0][0]).toBe('勇敢的小松鼠 软糯女童')
    expect(wrapper.emitted('resolved')).toEqual([[fakeSound]])
  })

  it('omits tone from speech generation settings when tone is auto', async () => {
    mockGenerateSoundTakes.mockResolvedValue([makeSample(3), makeSample(3), makeSample(3), makeSample(3)])

    const wrapper = mountSpeechModal()
    await wrapper.get('textarea').setValue('你好，欢迎来到森林探险！')
    const submitBtn = wrapper.findAll('button').find((b) => b.text() === '生成')!
    await submitBtn.trigger('click')
    await flushPromises()

    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes.mock.calls[0][0]).toEqual({
      kind: 'speech',
      prompt: '你好，欢迎来到森林探险！',
      speed: 1,
      style: 'female'
    })
  })

  it('uses local demo mode when opened inside the unauthenticated ~demo/sound-lab project', async () => {
    const demoProject = {
      owner: undefined,
      name: 'sound-lab',
      sounds: []
    } as unknown as SpxProject

    mockEnrichDemoSoundSettings.mockResolvedValue({
      name: '魔法跳跃',
      description: '魔法跳跃，起音干脆利落，尾音短促干净，时长约1.5秒。'
    })
    mockGenerateSoundTakes.mockResolvedValue([makeSample(1.5), makeSample(1.5), makeSample(1.5), makeSample(1.5)])

    const soundWrapper = mountSoundModal(demoProject)
    await soundWrapper.get('textarea').setValue('魔法跳跃')
    const soundSubmit = soundWrapper.findAll('button').find((b) => b.text() === '生成')!
    await soundSubmit.trigger('click')
    await flushPromises()

    expect(mockEnrichDemoSoundSettings).toHaveBeenCalledTimes(1)
    expect(mockEnrichSoundSettings).not.toHaveBeenCalled()

    await soundSubmit.trigger('click')
    await flushPromises()
    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes.mock.calls[0][4]).toEqual({ demo: true })

    mockGenerateSoundTakes.mockClear()
    const speechWrapper = mountSpeechModal(demoProject)
    await speechWrapper.get('textarea').setValue('你好，欢迎来到森林探险！')
    const speechSubmit = speechWrapper.findAll('button').find((b) => b.text() === '生成')!
    await speechSubmit.trigger('click')
    await flushPromises()
    expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundTakes.mock.calls[0][4]).toEqual({ demo: true })
  })

  it('uses local demo mode on signed-in projects when soundGenDemoEnabled is active on preview builds', async () => {
    const { setSoundGenDemoEnabled } = await import('./samples')
    setSoundGenDemoEnabled(true)
    try {
      const signedInProject = {
        owner: 'alice',
        name: 'my-game',
        sounds: []
      } as unknown as SpxProject

      mockEnrichDemoSoundSettings.mockResolvedValue({
        name: '清脆金币',
        description: '清脆金币，起音干脆利落，尾音短促干净，时长约1.5秒。'
      })
      mockGenerateSoundTakes.mockResolvedValue([makeSample(1.5), makeSample(1.5), makeSample(1.5), makeSample(1.5)])

      const soundWrapper = mountSoundModal(signedInProject)
      await soundWrapper.get('textarea').setValue('清脆金币')
      const soundSubmit = soundWrapper.findAll('button').find((b) => b.text() === '生成')!
      await soundSubmit.trigger('click')
      await flushPromises()

      expect(mockEnrichDemoSoundSettings).toHaveBeenCalledTimes(1)
      expect(mockEnrichSoundSettings).not.toHaveBeenCalled()

      await soundSubmit.trigger('click')
      await flushPromises()
      expect(mockGenerateSoundTakes).toHaveBeenCalledTimes(1)
      expect(mockGenerateSoundTakes.mock.calls[0][4]).toEqual({ demo: true })
    } finally {
      setSoundGenDemoEnabled(false)
    }
  })
})

describe('samples demo helpers', () => {
  afterEach(async () => {
    const actualSamples = await vi.importActual<typeof import('./samples')>('./samples')
    actualSamples.setSoundGenDemoEnabled(false)
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('identifies demo projects or preview demo flag and enriches music/ambience/effect prompts locally', async () => {
    const actualSamples = await vi.importActual<typeof import('./samples')>('./samples')
    vi.useFakeTimers()
    expect(actualSamples.isSoundDemoProject(null)).toBe(false)
    expect(actualSamples.isSoundDemoProject({ owner: 'alice', name: 'sound-lab' } as unknown as SpxProject)).toBe(false)
    expect(actualSamples.isSoundDemoProject({ owner: undefined, name: 'other' } as unknown as SpxProject)).toBe(false)
    expect(actualSamples.isSoundDemoProject({ owner: undefined, name: 'sound-lab' } as unknown as SpxProject)).toBe(
      true
    )
    expect(actualSamples.shouldUseSoundDemo({ owner: 'alice', name: 'my-game' } as unknown as SpxProject)).toBe(false)
    actualSamples.setSoundGenDemoEnabled(true)
    expect(actualSamples.shouldUseSoundDemo({ owner: 'alice', name: 'my-game' } as unknown as SpxProject)).toBe(true)
    actualSamples.setSoundGenDemoEnabled(false)

    const ctrl = new AbortController()
    const pMusic = actualSamples.enrichDemoSoundSettings('欢快的森林背景音乐', 'zh', ctrl.signal)
    const pAmb = actualSamples.enrichDemoSoundSettings('夜晚森林微风声', 'zh', ctrl.signal)
    const pSfx = actualSamples.enrichDemoSoundSettings('吃金币音效', 'en', ctrl.signal)
    await vi.runAllTimersAsync()

    const [musicRes, ambRes, sfxRes] = await Promise.all([pMusic, pAmb, pSfx])
    expect(musicRes.description).toContain('旋律')
    expect(ambRes.description).toContain('空间感')
    expect(sfxRes.description).toContain('crisp immediate attack')
  })

  it('generates 4 staggered demo takes for both sound and speech without calling backend task APIs', async () => {
    const actualSamples = await vi.importActual<typeof import('./samples')>('./samples')
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        blob: () => Promise.resolve(new Blob(['mp3-bytes'], { type: 'audio/mpeg' }))
      })
    )

    const ctrl = new AbortController()
    const readyIndices: number[] = []
    const soundPromise = actualSamples.generateSoundTakes(
      { kind: 'sound', prompt: '跳跃音效' },
      4,
      ctrl.signal,
      (idx) => readyIndices.push(idx),
      { demo: true }
    )
    await vi.runAllTimersAsync()
    const soundTakes = await soundPromise
    expect(soundTakes).toHaveLength(4)
    expect(readyIndices).toEqual([0, 1, 2, 3])

    const fetchMock = vi.mocked(fetch)
    fetchMock.mockClear()
    const speechPromise = actualSamples.generateSoundTakes(
      { kind: 'speech', prompt: '出发吧', style: 'child', tone: 'happy', speed: 1.25 },
      4,
      ctrl.signal,
      undefined,
      { demo: true }
    )
    await vi.runAllTimersAsync()
    const speechTakes = await speechPromise
    expect(speechTakes).toHaveLength(4)
    const fetchedUrls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(fetchedUrls.some((u) => u.includes('voice-longjielidou_v3.1'))).toBe(true)
    expect(fetchedUrls.some((u) => u.includes('voice-longpaopao_v3.1'))).toBe(true)
    expect(fetchedUrls.some((u) => u.includes('voice-longniuniu_v3.1'))).toBe(true)
    expect(fetchedUrls.some((u) => u.includes('voice-longhuohuo_v3.1'))).toBe(true)
  })
})
