import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import { Cancelled } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import { fromBlob } from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { Animation, AnimationSoundPlayback } from '@/models/game/animation'
import { Costume } from '@/models/game/costume'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { GameProject } from '@/models/game/project'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import { History } from '../../common/history'
import SpriteContentGenDetail from './SpriteContentGenDetail.vue'

const { extractAudioClip, useEditorCtx, invokeSoundModal, messageMock } = vi.hoisted(() => ({
  extractAudioClip: vi.fn<(...args: unknown[]) => Promise<Blob | null>>(),
  useEditorCtx: vi.fn(),
  invokeSoundModal: vi.fn<() => Promise<boolean>>(),
  messageMock: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    withLoading: vi.fn((p: Promise<unknown>) => p)
  }
}))

vi.mock('@/utils/audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/audio')>()),
  extractAudioClip
}))

vi.mock('@/utils/spx', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/spx')>()),
  adaptAudio: vi.fn(async (file) => file)
}))

vi.mock('@/utils/img-rendering', () => ({
  useRenderableImage: () => [ref(null), ref(false)]
}))

vi.mock('../EditorContextProvider.vue', () => ({ useEditorCtx }))

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useConfirmDialog: () => vi.fn(),
  useMessage: () => messageMock,
  useModal: () => invokeSoundModal
}))

const disposers: Array<() => void> = []
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
})

beforeEach(() => {
  extractAudioClip.mockReset()
  invokeSoundModal.mockReset()
  messageMock.error.mockReset()
  messageMock.success.mockReset()
})

function setup(loopMode = AnimationLoopMode.Loopable) {
  const project = new GameProject()
  disposers.push(() => project.dispose())
  const sprite = new Sprite('Hero')
  const baseCostume = new Costume('idle', mockFile('idle.png'))
  sprite.addCostume(baseCostume)
  project.addSprite(sprite)

  const gen = new AnimationGen({
    id: 'gen-walk',
    settings: {
      name: 'walk',
      description: 'walk forward',
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified,
      loopMode
    }
  })
  gen.pushVersion({
    taskId: 'task-1',
    settings: {
      description: 'walk forward',
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified,
      loopMode,
      referenceFrameUrl: null
    },
    referenceImageSelection: null,
    framesConfig: { startTime: 500, duration: 1200, interval: 100 }
  })
  sprite.addAnimationGen(gen)

  const history = new History(project)
  const videoFile = fromBlob('video.mp4', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/mp4' }))
  const finish = vi.fn(async (target: AnimationGen, options?: { id?: string | null }) => {
    const frame = new Costume('frame1', mockFile('frame1.png'))
    const animation = Animation.create(target.settings.name, [frame], { id: options?.id ?? undefined, duration: 1.2 })
    target.setResult(animation)
    return animation
  })

  const genState = {
    getGenerateState: () => ({ status: 'finished' as const }),
    getFinishState: () => ({ status: 'initial' as const }),
    getMedia: () => videoFile,
    isBusy: () => false,
    canGoPreviousVersion: () => false,
    resetFinishState: vi.fn(),
    finish
  }

  useEditorCtx.mockReturnValue({
    project,
    state: { history, genState }
  })

  // Wrap in a host component so `@vue/test-utils` does not walk cyclic reactive `gen.parent` via `options.props`.
  const Host = defineComponent({
    setup() {
      return () => h(SpriteContentGenDetail, { gen })
    }
  })
  const wrapper = mount(Host, {
    global: {
      plugins: [createI18n({ lang: 'en' })],
      directives: {
        radar: {
          mounted(el, binding) {
            el.setAttribute('data-radar', binding.value?.name ?? '')
          }
        }
      },
      stubs: {
        UIButton: {
          props: ['disabled', 'loading'],
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>'
        },
        UITooltip: { template: '<div><slot /><slot name="trigger" /></div>' },
        UIIcon: { template: '<i />' },
        UIEmpty: { template: '<div />' },
        UIError: { template: '<div />' },
        UIImg: { template: '<img />' },
        GenLoading: { template: '<div />' },
        GenStateFailed: { template: '<div />' },
        CostumeSettingsInput: { template: '<div />' },
        AnimationSettingsInput: { template: '<div />' },
        AnimationVideoPreview: { name: 'AnimationVideoPreview', props: ['soundEnabled'], template: '<div />' }
      }
    }
  })
  disposers.push(() => wrapper.unmount())

  async function clickApply() {
    await wrapper.get('[data-radar="finish-generation"]').trigger('click')
    await flushPromises()
  }

  return { wrapper, project, sprite, gen, history, finish, clickApply }
}

describe('SpriteContentGenDetail animation sound adoption', () => {
  it('binds the extracted clip sound and supports atomic undo/redo when the user chooses to bind sound', async () => {
    extractAudioClip.mockResolvedValue(new Blob(['wav-bytes'], { type: 'audio/wav' }))
    invokeSoundModal.mockResolvedValue(true)
    const { project, sprite, history, finish, clickApply } = setup(AnimationLoopMode.Loopable)

    await clickApply()

    expect(extractAudioClip).toHaveBeenCalledWith(expect.any(ArrayBuffer), 0.5, 1.2)
    expect(invokeSoundModal).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledTimes(1)
    expect(project.sounds).toHaveLength(1)
    const addedSound: Sound = project.sounds[0]
    expect(addedSound.name).toBe('walk')
    expect(sprite.animationGens).toHaveLength(0)
    expect(sprite.animations).toHaveLength(1)
    expect(sprite.animations[0].sound).toBe(addedSound.id)
    expect(sprite.animations[0].soundPlayback).toBe(AnimationSoundPlayback.Loop)
    expect(messageMock.success).toHaveBeenCalledWith('Animation applied')

    await history.undo()
    const restoredSprite = project.sprites[0]
    expect(project.sounds).toHaveLength(0)
    expect(restoredSprite.animations).toHaveLength(0)
    expect(restoredSprite.animationGens).toHaveLength(1)

    await history.redo()
    const redoneSprite = project.sprites[0]
    expect(project.sounds).toHaveLength(1)
    expect(redoneSprite.animationGens).toHaveLength(0)
    expect(redoneSprite.animations).toHaveLength(1)
    expect(redoneSprite.animations[0].sound).toBe(project.sounds[0].id)
    expect(redoneSprite.animations[0].soundPlayback).toBe(AnimationSoundPlayback.Loop)
  })

  it('enables sound in the video preview', () => {
    const { wrapper } = setup()
    expect(wrapper.findComponent({ name: 'AnimationVideoPreview' }).props('soundEnabled')).not.toBe(false)
  })

  it('sets soundPlayback to Once for non-loopable animations', async () => {
    extractAudioClip.mockResolvedValue(new Blob(['wav-bytes'], { type: 'audio/wav' }))
    invokeSoundModal.mockResolvedValue(true)
    const { project, sprite, clickApply } = setup(AnimationLoopMode.NonLoopable)

    await clickApply()

    expect(project.sounds).toHaveLength(1)
    expect(sprite.animations[0].sound).toBe(project.sounds[0].id)
    expect(sprite.animations[0].soundPlayback).toBe(AnimationSoundPlayback.Once)
  })

  it('applies the animation muted without creating a sound when the user chooses Apply muted', async () => {
    extractAudioClip.mockResolvedValue(new Blob(['wav-bytes'], { type: 'audio/wav' }))
    invokeSoundModal.mockResolvedValue(false)
    const { project, sprite, finish, clickApply } = setup()

    await clickApply()

    expect(invokeSoundModal).toHaveBeenCalledTimes(1)
    expect(finish).toHaveBeenCalledTimes(1)
    expect(project.sounds).toHaveLength(0)
    expect(sprite.animations).toHaveLength(1)
    expect(sprite.animations[0].sound).toBeNull()
  })

  it('aborts applying before frame extraction when the user cancels the sound modal', async () => {
    extractAudioClip.mockResolvedValue(new Blob(['wav-bytes'], { type: 'audio/wav' }))
    invokeSoundModal.mockRejectedValue(new Cancelled('Modal dismissed'))
    const { project, sprite, finish, clickApply } = setup()

    await clickApply()

    expect(invokeSoundModal).toHaveBeenCalledTimes(1)
    expect(finish).not.toHaveBeenCalled()
    expect(project.sounds).toHaveLength(0)
    expect(sprite.animations).toHaveLength(0)
    expect(sprite.animationGens).toHaveLength(1)
    expect(messageMock.error).not.toHaveBeenCalled()
  })

  it.each(['silent', 'no-audio-track'] as const)(
    'skips the sound modal and applies muted when the clip is %s',
    async (kind) => {
      if (kind === 'silent') extractAudioClip.mockResolvedValue(null)
      else extractAudioClip.mockRejectedValue(new Error('Unable to decode audio data'))
      const { project, sprite, finish, clickApply } = setup()

      await clickApply()

      expect(invokeSoundModal).not.toHaveBeenCalled()
      expect(finish).toHaveBeenCalledTimes(1)
      expect(project.sounds).toHaveLength(0)
      expect(sprite.animations).toHaveLength(1)
      expect(sprite.animations[0].sound).toBeNull()
    }
  )
})
