import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import { FS } from '@/models/common/fs'
import { fromBlob } from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { Animation, AnimationSoundPlayback } from '@/models/game/animation'
import { Costume } from '@/models/game/costume'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { History } from '../../common/history'
import SpriteContentGenDetail from './SpriteContentGenDetail.vue'

const { extractAudioClip, useGameEditorState } = vi.hoisted(() => ({
  extractAudioClip: vi.fn<(...args: unknown[]) => Promise<Blob | null>>(),
  useGameEditorState: vi.fn()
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

vi.mock('../GameEditorStateProvider.vue', () => ({ useGameEditorState }))

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useConfirmDialog: () => vi.fn(),
  useMessage: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() })
}))

const disposers: Array<() => void> = []
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
})

beforeEach(() => {
  extractAudioClip.mockReset()
})

function setup(loopMode = AnimationLoopMode.Loopable) {
  const project = new GameProject(new FS())
  disposers.push(() => project.dispose())
  const sprite = new Sprite(new FS(), 'Hero')
  const baseCostume = new Costume(new FS(), 'idle', mockFile('idle.png'))
  sprite.addCostume(baseCostume)
  project.addSprite(sprite)

  const settings = {
    description: 'walk forward',
    artStyle: ArtStyle.Unspecified,
    perspective: Perspective.Unspecified,
    loopMode
  }
  const gen = new AnimationGen({ id: 'gen-walk', settings: { name: 'walk', ...settings } })
  gen.pushVersion({
    taskId: 'task-1',
    settings: { ...settings, referenceFrameUrl: null },
    referenceImageSelection: null,
    framesConfig: { startTime: 500, duration: 1250, interval: 100 }
  })
  sprite.addAnimationGen(gen)

  const history = new History(project)
  const media = shallowRef(fromBlob('video.mp4', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/mp4' })))
  const finish = vi.fn(async (target: AnimationGen, options?: { id?: string | null }) => {
    const frame = new Costume(new FS(), 'frame1', mockFile('frame1.png'))
    const animation = Animation.create(target.settings.name, [frame], { id: options?.id ?? undefined, duration: 1.2 })
    target.setResult(animation)
    return animation
  })

  const genState = {
    getGenerateState: () => ({ status: 'finished' as const }),
    getFinishState: () => ({ status: 'initial' as const }),
    getMedia: () => media.value,
    isBusy: () => false,
    canGoPreviousVersion: () => false,
    resetFinishState: vi.fn(),
    finish
  }

  useGameEditorState.mockReturnValue({
    project,
    history,
    genState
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
        UITooltip: true,
        GenLoading: { template: '<div><slot /></div>' },
        AnimationSettingsInput: true,
        AnimationVideoPreview: true
      }
    }
  })
  disposers.push(() => wrapper.unmount())

  async function clickApply() {
    await wrapper.get('[data-radar="finish-generation"]').trigger('click')
    await flushPromises()
  }

  return { wrapper, project, sprite, gen, history, finish, media, clickApply }
}

describe('SpriteContentGenDetail animation sound adoption', () => {
  const clip = new Blob(['wav-bytes'], { type: 'audio/wav' })

  it.each([
    [AnimationLoopMode.Loopable, AnimationSoundPlayback.Loop],
    [AnimationLoopMode.NonLoopable, AnimationSoundPlayback.Once]
  ])('binds the sound of a %s animation in one undoable step', async (loopMode, playback) => {
    extractAudioClip.mockResolvedValue(clip)
    const { project, history, clickApply } = setup(loopMode)
    function expectBound() {
      expect(project.sounds.map((s) => s.name)).toEqual(['walk'])
      expect(project.sprites[0].animationGens).toHaveLength(0)
      expect(project.sprites[0].animations).toHaveLength(1)
      expect(project.sprites[0].animations[0].sound).toBe(project.sounds[0].id)
      expect(project.sprites[0].animations[0].soundPlayback).toBe(playback)
    }

    await clickApply()

    expect(extractAudioClip).toHaveBeenCalledWith(expect.any(ArrayBuffer), 0.5, 1.7)
    expectBound()

    await history.undo()
    expect(project.sounds).toHaveLength(0)
    expect(project.sprites[0].animations).toHaveLength(0)
    expect(project.sprites[0].animationGens).toHaveLength(1)

    await history.redo()
    expectBound()
  })

  it('applies without a sound when there is nothing to hear', async () => {
    extractAudioClip.mockResolvedValue(null)
    const { project, sprite, clickApply } = setup()

    await clickApply()

    expect(sprite.animations).toHaveLength(1)
    expect(sprite.animations[0].sound).toBeNull()
    expect(project.sounds).toHaveLength(0)
  })

  it('leaves the sound out when the user turns it off', async () => {
    extractAudioClip.mockResolvedValue(clip)
    const { wrapper, project, sprite, clickApply } = setup()
    wrapper.getComponent({ name: 'AnimationVideoPreview' }).vm.$emit('update:keepSound', false)

    await clickApply()

    expect(sprite.animations).toHaveLength(1)
    expect(sprite.animations[0].sound).toBeNull()
    expect(project.sounds).toHaveLength(0)
  })

  it('turns the sound back on for another video', async () => {
    const { wrapper, media } = setup()
    const preview = () => wrapper.getComponent({ name: 'AnimationVideoPreview' })
    preview().vm.$emit('update:keepSound', false)

    media.value = fromBlob('other.mp4', new Blob([new Uint8Array([5])], { type: 'video/mp4' }))
    await flushPromises()

    expect(preview().props('keepSound')).toBe(true)
  })
})
