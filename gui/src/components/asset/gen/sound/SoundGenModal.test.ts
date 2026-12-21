import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Cancelled } from '@/utils/exception'
import type { GameProject } from '@/models/game/project'
import SoundGenModal, { type SoundGenMode } from './SoundGenModal.vue'
import SoundWaveform from './SoundWaveform.vue'
import type { SoundSample } from './audio'

const mockGenerateSoundSamples = vi.fn()
const mockGenerateSpeechSample = vi.fn()
const mockGetVoicePreview = vi.fn()
const mockEnrichSoundSettings = vi.fn()
const mockConfirm = vi.fn()
const mockCreateSound = vi.fn()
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

vi.mock('@/models/game/sound', () => ({
  Sound: {
    create: (...args: unknown[]) => mockCreateSound(...args)
  }
}))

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
    useMessageHandle: (fn: (...args: unknown[]) => Promise<unknown>) => ({ fn, isLoading: ref(false) })
  }
})

vi.mock('@/utils/player-registry', () => ({
  registerPlayer: () => ({ onStart: vi.fn(), onStopped: vi.fn() })
}))

vi.mock('@/components/asset/library/SoundItem.vue', () => ({
  default: defineComponent({
    props: { asset: { type: Object, required: true }, selected: { type: Boolean, default: false } },
    emits: ['click'],
    setup(props, { emit }) {
      return () =>
        h(
          'li',
          { 'data-test': 'library-sound-item', 'data-id': props.asset.id, onClick: () => emit('click') },
          props.asset.displayName
        )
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

vi.mock('@/components/editor/game/common/PlayControl.vue', () => ({
  default: defineComponent({
    props: {
      playing: { type: Object, default: null },
      size: { type: String, default: 'medium' },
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

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui')>()
  return {
    ...actual,
    UIModal: defineComponent({
      props: { visible: Boolean },
      emits: ['update:visible'],
      setup(props, { slots }) {
        return () => (props.visible ? h('div', { 'data-test': 'modal' }, slots.default?.()) : null)
      }
    }),
    UIDropdown: defineComponent({
      props: { visible: Boolean, disabled: Boolean },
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
    }),
    UITooltip: defineComponent({
      props: { visible: Boolean },
      emits: ['update:visible'],
      setup(_props, { slots }) {
        return () => h('div', { 'data-test': 'ui-tooltip' }, slots.trigger?.())
      }
    }),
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
    useUIVariables: () => ({ color: { primary: { main: '#0bc0cf' }, grey: { 500: '#c8d1dc' } } })
  }
})

vi.mock('../common/SettingsInput.vue', () => ({
  settingsInputCtxKey: Symbol('settingsInputCtxKey'),
  default: defineComponent({
    props: {
      description: { type: String, required: true },
      placeholder: { type: String, default: null },
      disabled: Boolean,
      enrichable: { type: Boolean, default: true },
      enriching: Boolean
    },
    emits: ['update:description', 'enrich'],
    setup(props, { slots, emit }) {
      return () =>
        h('div', { 'data-test': 'settings-input', 'data-enrichable': String(props.enrichable) }, [
          h('textarea', {
            value: props.description,
            placeholder: props.placeholder ?? undefined,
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
        ])
    }
  })
}))

function makeSample(seconds = 3, mimeType = 'audio/mpeg'): SoundSample {
  return { blob: new Blob(['mp3'], { type: mimeType }), seconds }
}

function mountModal(initialMode: SoundGenMode = 'sound', project: GameProject | null = null) {
  return mount(SoundGenModal, {
    props: { visible: true, project, initialMode },
    global: {
      mocks: { $t: (msg: { zh?: string; en?: string }) => msg.zh ?? msg.en ?? '' },
      directives: { radar: () => undefined }
    }
  })
}

function findButton(wrapper: ReturnType<typeof mountModal>, text: string) {
  const found = wrapper.findAll('button').find((b) => b.text().trim() === text)
  if (found == null) throw new Error(`Button "${text}" not found`)
  return found
}

describe('SoundGenModal', () => {
  let audioInstances: Array<{ play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; currentTime: number }>

  beforeEach(() => {
    vi.clearAllMocks()
    audioInstances = []
    mockListAssets.mockResolvedValue({ data: [], total: 0 })
    mockConfirm.mockResolvedValue(undefined)
    mockCreateSound.mockImplementation(async (name: string) => ({ id: 's-1', name }))
    mockEnrichSoundSettings.mockImplementation(async (input: string) => ({
      name: '清脆跳跃',
      description: `${input}（细节已丰富）`,
      category: 'effect'
    }))
    mockGenerateSoundSamples.mockImplementation(
      async (
        _settings: unknown,
        count: number,
        _signal: AbortSignal,
        onReady?: (i: number, s: SoundSample) => void
      ) => {
        const samples = Array.from({ length: count }, (_, i) => makeSample(2 + i))
        samples.forEach((s, i) => onReady?.(i, s))
        return samples
      }
    )
    mockGenerateSpeechSample.mockResolvedValue(makeSample(4.5))
    mockGetVoicePreview.mockResolvedValue(makeSample(1.8))

    vi.stubGlobal(
      'Audio',
      class {
        currentTime = 0
        duration = 4.5
        paused = false
        ended = false
        onended: (() => void) | null = null
        onerror: (() => void) | null = null
        play = vi.fn(async () => undefined)
        pause = vi.fn()
        constructor() {
          audioInstances.push(this)
        }
      }
    )
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('auto-enriches on first submit, generates 4 takes on second submit, and adopts selected take with metadata', async () => {
    const wrapper = mountModal('sound')

    await wrapper.find('textarea').setValue('清脆的跳跃声')
    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledWith(
      '清脆的跳跃声',
      { description: '清脆的跳跃声', category: 'unspecified' },
      undefined,
      'zh',
      expect.any(AbortSignal)
    )
    expect(mockGenerateSoundSamples).not.toHaveBeenCalled()
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('清脆的跳跃声（细节已丰富）')

    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    expect(mockGenerateSoundSamples).toHaveBeenCalledWith(
      { name: '清脆跳跃', category: 'effect', description: '清脆的跳跃声（细节已丰富）' },
      4,
      expect.any(AbortSignal),
      expect.any(Function)
    )
    expect(findButton(wrapper, '重新生成')).toBeDefined()

    const cards = wrapper.findAll('.sound-take-card')
    expect(cards).toHaveLength(4)
    expect(findButton(wrapper, '采用').attributes('disabled')).toBeDefined()

    await cards[1].trigger('click')
    await findButton(wrapper, '采用').trigger('click')
    await flushPromises()

    expect(mockCreateSound).toHaveBeenCalledWith('清脆跳跃 2', expect.anything(), {
      assetMetadata: {
        description: '清脆的跳跃声（细节已丰富）',
        extraSettings: { category: 'effect' }
      }
    })
    expect(wrapper.emitted('resolved')?.[0]?.[0]).toMatchObject({ name: '清脆跳跃 2' })
  })

  it('generates immediately when user already clicked inline enrich', async () => {
    const wrapper = mountModal('sound')
    await wrapper.find('textarea').setValue('激光枪射击')
    await wrapper.find('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    expect(mockEnrichSoundSettings).toHaveBeenCalledTimes(1)
    expect(mockGenerateSoundSamples).toHaveBeenCalledTimes(1)
  })

  it('adapts duration presets by type, resets incompatible duration on enrich, and sends integer ms', async () => {
    mockEnrichSoundSettings.mockResolvedValueOnce({
      name: '短促跳跃',
      description: '短促跳跃音效',
      category: 'effect'
    })
    const wrapper = mountModal('sound')
    await wrapper.find('textarea').setValue('背景配乐')

    const dropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    await dropdowns[0].find('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await findButton(wrapper, '背景音乐').trigger('click')
    await dropdowns[1].find('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await findButton(wrapper, '20s').trigger('click')
    expect(dropdowns[1].text()).toContain('20s')

    // Enrich changes category from music -> effect, resetting incompatible 20s duration to Auto
    await wrapper.find('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()
    expect(dropdowns[0].text()).toContain('音效')
    expect(dropdowns[1].text()).toContain('自动')

    // Choose 5s effect duration and verify integer milliseconds payload
    await dropdowns[1].find('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await findButton(wrapper, '5s').trigger('click')
    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    expect(mockGenerateSoundSamples).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'effect', duration: 5000 }),
      4,
      expect.any(AbortSignal),
      expect.any(Function)
    )
  })

  it('searches the sound asset library first and adopts a matched asset directly', async () => {
    vi.useFakeTimers()
    try {
      const asset = { id: 'asset-jump', displayName: '清脆跳跃', type: 'sound' }
      const converted = { id: 'sound-lib', name: '清脆跳跃' }
      mockListAssets.mockResolvedValue({ data: [asset], total: 1 })
      mockAsset2Sound.mockResolvedValue(converted)

      const wrapper = mountModal('sound')
      await wrapper.find('textarea').setValue('跳跃')
      await vi.advanceTimersByTimeAsync(600)
      await flushPromises()

      await wrapper.find('[data-test="library-sound-item"]').trigger('click')
      await findButton(wrapper, '采用').trigger('click')
      await flushPromises()

      expect(mockAsset2Sound).toHaveBeenCalledWith(asset)
      expect(wrapper.emitted('resolved')?.[0]?.[0]).toEqual(converted)
    } finally {
      vi.useRealTimers()
    }
  })

  it('snapshots metadata at generation start, reconciles partial backend counts, and avoids stacked close confirms', async () => {
    let resolveSamples!: (samples: SoundSample[]) => void
    mockGenerateSoundSamples.mockImplementationOnce(
      (_s: unknown, _c: number, _sig: AbortSignal, onReady?: (i: number, s: SoundSample) => void) =>
        new Promise<SoundSample[]>((resolve) => {
          resolveSamples = (samples) => {
            samples.forEach((s, i) => onReady?.(i, s))
            resolve(samples)
          }
        })
    )
    const wrapper = mountModal('sound')
    await wrapper.find('textarea').setValue('原始跳跃声')
    await wrapper.find('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()

    await findButton(wrapper, '生成').trigger('click')
    expect(wrapper.findAll('[data-test="gen-loading"]')).toHaveLength(4)

    // Backend returns only 2 samples instead of 4
    resolveSamples([makeSample(2), makeSample(3)])
    await flushPromises()
    expect(wrapper.findAll('.sound-take-card')).toHaveLength(2)

    // Editing prompt after generation must not overwrite snapshotted take metadata
    await wrapper.find('textarea').setValue('另一个不相关的提示词')
    await wrapper.findAll('.sound-take-card')[0].trigger('click')
    await findButton(wrapper, '采用').trigger('click')
    await flushPromises()
    expect(mockCreateSound).toHaveBeenCalledWith('清脆跳跃 1', expect.anything(), {
      assetMetadata: { description: '原始跳跃声（细节已丰富）', extraSettings: { category: 'effect' } }
    })

    // Trigger close twice while confirm is pending -> only one confirm opens
    let resolveConfirm!: () => void
    mockConfirm.mockImplementationOnce(() => new Promise<void>((r) => (resolveConfirm = r)))
    await wrapper.find('.close').trigger('click')
    await wrapper.find('.close').trigger('click')
    expect(mockConfirm).toHaveBeenCalledTimes(1)
    resolveConfirm()
    await flushPromises()
    expect(wrapper.emitted('cancelled')).toHaveLength(1)
  })

  it('closes immediately when untouched, and confirms + aborts when closing with unsaved work', async () => {
    const untouched = mountModal('sound')
    await untouched.find('.close').trigger('click')
    expect(mockConfirm).not.toHaveBeenCalled()
    expect(untouched.emitted('cancelled')).toHaveLength(1)

    let aborted = false
    mockGenerateSoundSamples.mockImplementationOnce(
      (_s: unknown, _c: number, signal: AbortSignal) =>
        new Promise<SoundSample[]>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true
            reject(new DOMException('aborted', 'AbortError'))
          })
        })
    )
    const active = mountModal('sound')
    await active.find('textarea').setValue('森林背景音乐')
    await active.find('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()
    await findButton(active, '生成').trigger('click')

    mockConfirm.mockRejectedValueOnce(new Cancelled())
    await active.find('.close').trigger('click')
    await flushPromises()
    expect(active.emitted('cancelled')).toBeUndefined()
    expect(aborted).toBe(false)

    mockConfirm.mockResolvedValueOnce(undefined)
    await active.find('.close').trigger('click')
    await flushPromises()
    expect(aborted).toBe(true)
    expect(active.emitted('cancelled')).toHaveLength(1)
  })

  it('preserves mode drafts without outputs, and confirms before switching tabs when results exist', async () => {
    const wrapper = mountModal('sound')
    await wrapper.find('textarea').setValue('跳跃音效草稿')
    await findButton(wrapper, '角色配音').trigger('click')
    await flushPromises()
    expect(mockConfirm).not.toHaveBeenCalled()

    await wrapper.find('textarea').setValue('出发吧！')
    await findButton(wrapper, '音效 / 音乐').trigger('click')
    await flushPromises()
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('跳跃音效草稿')

    // Generate results, then confirm switch clears them
    await wrapper.find('[data-test="inline-enrich"]').trigger('click')
    await flushPromises()
    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    mockConfirm.mockRejectedValueOnce(new Cancelled())
    await findButton(wrapper, '角色配音').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.sound-take-card')).toHaveLength(4)

    mockConfirm.mockResolvedValueOnce(undefined)
    await findButton(wrapper, '角色配音').trigger('click')
    await flushPromises()
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('出发吧！')
  })

  it('handles voiceover synthesis: cascaded voice selector, preview, omit auto tone, and adopt', async () => {
    const wrapper = mountModal('speech')
    expect(wrapper.find('[data-test="settings-input"]').attributes('data-enrichable')).toBe('false')

    const dropdowns = wrapper.findAll('[data-test="ui-dropdown"]')
    await dropdowns[0].find('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await findButton(wrapper, '男声').trigger('click')
    await dropdowns[0].findAll('[data-test="play-control"]')[0].trigger('click')
    await flushPromises()
    expect(mockGetVoicePreview).toHaveBeenCalledWith('deep-male')

    await findButton(wrapper, '阳光青年').trigger('click')
    await wrapper.find('textarea').setValue('出发吧，一起去森林探险！')
    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    expect(mockGenerateSpeechSample).toHaveBeenCalledWith(
      { category: 'speech', text: '出发吧，一起去森林探险！', voice: 'sunny-youth', speed: 1 },
      expect.any(AbortSignal)
    )
    expect(mockGenerateSpeechSample.mock.calls[0][0]).not.toHaveProperty('tone')

    await findButton(wrapper, '采用').trigger('click')
    await flushPromises()
    expect(mockCreateSound).toHaveBeenCalledWith('出发吧 阳光青年', expect.anything(), {
      assetMetadata: { description: '出发吧，一起去森林探险！' }
    })
  })

  it('positions voiceover playhead on waveform seek without auto-playing, then starts from that offset on Play', async () => {
    const wrapper = mountModal('speech')
    await wrapper.find('textarea').setValue('欢迎来到魔法森林')
    await findButton(wrapper, '生成').trigger('click')
    await flushPromises()

    wrapper.findComponent(SoundWaveform).vm.$emit('seek', 0.5)
    await flushPromises()
    expect(audioInstances).toHaveLength(0)

    await wrapper.find('.speech-result-card [data-test="play-control"]').trigger('click')
    await flushPromises()
    expect(audioInstances).toHaveLength(1)
    expect(audioInstances[0].currentTime).toBeCloseTo(2.25, 2)
  })

  it('ignores stale voice preview fetches that resolve after the voice dropdown closes', async () => {
    let resolvePreview!: (sample: SoundSample) => void
    mockGetVoicePreview.mockImplementationOnce(() => new Promise<SoundSample>((r) => (resolvePreview = r)))

    const wrapper = mountModal('speech')
    const voiceDropdown = wrapper.findAll('[data-test="ui-dropdown"]')[0]
    await voiceDropdown.find('[data-test="dropdown-trigger-wrap"]').trigger('click')
    await voiceDropdown.findAll('[data-test="play-control"]')[0].trigger('click')
    // Close dropdown before preview resolves
    await voiceDropdown.find('[data-test="dropdown-trigger-wrap"]').trigger('click')

    resolvePreview(makeSample(1.8))
    await flushPromises()
    expect(audioInstances).toHaveLength(0)
  })
})
