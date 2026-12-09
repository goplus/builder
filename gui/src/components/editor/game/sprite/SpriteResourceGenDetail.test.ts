import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { h, ref } from 'vue'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { initDayjs } from '@/setup/dayjs'
import { createI18n } from '@/utils/i18n'
import { Cancelled, DefaultException } from '@/utils/exception'
import { TaskType } from '@/apis/aigc'
import * as fileHelpers from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { makeGameProject } from '@/models/game/common/test'
import { Costume } from '@/models/game/costume'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import { SpriteResourceGen } from '@/models/game/gen/sprite-resource-gen'
import { mockSaveFile } from '@/models/game/gen/test-helpers'
import { Sprite } from '@/models/game/sprite'
import { UIConfigProvider } from '@/components/ui'
import CheckerboardBackground from './CheckerboardBackground.vue'
import SpriteResourceGenDetail from './SpriteResourceGenDetail.vue'

const api = setupAigcMock()
initDayjs()
const i18n = createI18n({ lang: 'en' })
const finishMock = vi.fn()
const messageErrorMock = vi.fn()
const renderableImageElement = ref<HTMLImageElement | null>(null)
const renderableLoading = ref(false)

vi.mock('../EditorContextProvider.vue', () => ({
  useEditorCtx: () => ({ state: { history: {}, genState: { spriteResources: { finish: finishMock } } } })
}))

vi.mock('@/utils/img-rendering', () => ({
  useRenderableImage: () => [renderableImageElement, renderableLoading]
}))

vi.mock('@/utils/dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/dom')>()),
  useContentSize: () => ref({ width: 640, height: 480 })
}))

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useMessage: () => ({ error: messageErrorMock, success: vi.fn(), info: vi.fn(), warning: vi.fn() }),
  useConfirmDialog: () => vi.fn().mockResolvedValue(undefined)
}))

function setupGen(type: 'costume' | 'animation' = 'costume') {
  const project = makeGameProject()
  const sprite = Sprite.create('Fox', '')
  const defaultCostume = new Costume('default', mockFile('default.png'))
  sprite.addCostume(defaultCostume)
  project.addSprite(sprite)
  const gen =
    type === 'costume'
      ? new CostumeGen(i18n, sprite, project, { settings: { name: 'cape', description: 'Red cape' } })
      : new AnimationGen(i18n, sprite, project, {
          settings: { name: 'walk', description: 'Walking cycle' },
          referenceCostumeId: defaultCostume.id
        })
  const item = new SpriteResourceGen(gen)
  const wrapper = mount(
    { render: () => h(UIConfigProvider, null, { default: () => h(SpriteResourceGenDetail, { item }) }) },
    {
      global: {
        plugins: [i18n],
        directives: { radar: {} },
        stubs: {
          CostumeSettingsInput: true,
          AnimationSettingsInput: true,
          AnimationVideoPreview: true,
          GenLoading: { template: '<div class="gen-loading-stub"><slot /></div>' },
          GenerationGameLoading: {
            props: ['visible', 'completed', 'cover'],
            template:
              '<div class="gen-game-loading-stub" :data-visible="visible" :data-completed="completed"><slot /></div>'
          }
        }
      }
    }
  )
  onTestFinished(() => {
    wrapper.unmount()
    item.dispose()
    project.dispose()
  })
  return { item, gen, wrapper }
}

describe('SpriteResourceGenDetail', () => {
  beforeEach(() => {
    api.reset()
    mockSaveFile()
    finishMock.mockReset()
    messageErrorMock.mockReset()
    renderableImageElement.value = { src: 'blob:preview', naturalWidth: 512, naturalHeight: 512 } as HTMLImageElement
    renderableLoading.value = false
    vi.spyOn(fileHelpers, 'getImageSize').mockResolvedValue({ width: 512, height: 512 })
  })

  it('shows Generation failed and restores the previous version on Back after a failed retry', async () => {
    const { item, wrapper } = setupGen()
    expect.assert(item.gen instanceof CostumeGen)
    await item.gen.generate()

    api.injectErrorOnce('subscribeTaskEvents', new Error('Network error'))
    await expect(item.gen.generate()).rejects.toThrow('Network error')
    await flushPromises()

    expect(wrapper.text()).toContain('Generation failed')
    expect(wrapper.text()).not.toContain('Version 1')

    await wrapper
      .findAll('button')
      .find((b) => b.text().trim() === 'Back')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Version 1')
    expect(item.hasMedia).toBe(true)
  })

  it('renders costume preview on white, locks settings while saving, and handles finish errors', async () => {
    const { item, wrapper } = setupGen()
    expect.assert(item.gen instanceof CostumeGen)
    await item.gen.generate()
    renderableImageElement.value = null
    renderableLoading.value = true
    await flushPromises()

    expect(wrapper.findComponent(CheckerboardBackground).exists()).toBe(false)
    const preview = wrapper.get('.bg-white').element.parentElement!
    expect(preview.style.width).toBe('480px')
    expect(preview.style.height).toBe('480px')
    expect(wrapper.findComponent({ name: 'UIImg' }).classes()).toContain('bg-white')
    expect(wrapper.findComponent({ name: 'UIImg' }).props('loading')).toBe(true)

    // Lock settings container while finishState is running.
    let resolveCreate!: (c: Costume) => void
    vi.spyOn(Costume, 'create').mockImplementationOnce(
      () => new Promise<Costume>((resolve) => (resolveCreate = resolve))
    )
    const saving = item.gen.finish()
    await flushPromises()
    expect(wrapper.find('costume-settings-input-stub').element.parentElement!.hasAttribute('inert')).toBe(true)
    const created = new Costume('cape', mockFile('cape.png'))
    vi.spyOn(created, 'autoFit').mockResolvedValue()
    resolveCreate(created)
    await saving
    item.gen.resetFinishState()

    // Inline error surface on finish failure (no duplicate toast), silent on Cancelled, toast on stale-version error.
    finishMock.mockImplementationOnce(async () => {
      vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Error('disk full'))
      return item.gen.finish()
    })
    const finishBtn = wrapper.findAll('button').find((b) => b.text().trim() === 'Apply')!
    await finishBtn.trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(true)
    expect(messageErrorMock).not.toHaveBeenCalled()

    vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Cancelled('aborted'))
    await item.gen.finish().catch(() => {})
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(false)

    item.gen.resetFinishState()
    finishMock.mockRejectedValueOnce(new DefaultException({ en: 'changed', zh: '已变化' }))
    await finishBtn.trigger('click')
    await flushPromises()
    expect(messageErrorMock).toHaveBeenCalledWith('Failed to finish costume generation (changed)')
  })

  it('drives GenerationGameLoading across running and finished animation states', async () => {
    const { gen, wrapper } = setupGen('animation')
    expect.assert(gen instanceof AnimationGen)

    let releaseVideo!: () => void
    api.registerTaskHandler(TaskType.GenerateAnimationVideo, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (releaseVideo = resolve))
      yield* defaultHandler()
    })

    expect(wrapper.find('.gen-game-loading-stub').attributes('data-visible')).toBe('false')
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-completed')).toBe('false')

    const generating = gen.generateVideo()
    await api.waitForTaskCount(1)
    await flushPromises()
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-visible')).toBe('true')
    expect(wrapper.find('.gen-game-loading-stub').text()).toContain('Generating animation...')

    releaseVideo()
    await generating
    await flushPromises()
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-visible')).toBe('true')
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-completed')).toBe('true')

    const video = wrapper.getComponent({ name: 'AnimationVideoPreview' })
    video.vm.$emit('ready')
    video.vm.$emit('update:mediaSize', { width: 1280, height: 720 })
    await flushPromises()
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-visible')).toBe('false')
    const preview = video.element.parentElement!
    expect(preview.style.width).toBe('592px')
    expect(preview.style.height).toBe('391px')
  })
})
