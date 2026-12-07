import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { h, ref } from 'vue'
import { setupAigcMock } from '@/models/spx/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { initDayjs } from '@/setup/dayjs'
import { createI18n } from '@/utils/i18n'
import { Cancelled, DefaultException } from '@/utils/exception'
import * as fileHelpers from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { makeSpxProject } from '@/models/spx/common/test'
import { TaskType } from '@/apis/aigc'
import { Costume } from '@/models/spx/costume'
import { AnimationGen } from '@/models/spx/gen/animation-gen'
import { CostumeGen } from '@/models/spx/gen/costume-gen'
import { SpriteResourceGen } from '@/models/spx/gen/sprite-resource-gen'
import { mockSaveFile } from '@/models/spx/gen/test-helpers'
import { Sprite } from '@/models/spx/sprite'
import { UIConfigProvider } from '@/components/ui'
import CheckerboardBackground from './CheckerboardBackground.vue'
import SpriteResourceGenDetail from './SpriteResourceGenDetail.vue'

const api = setupAigcMock()
initDayjs()
const i18n = createI18n({ lang: 'en' })
const adoptMock = vi.fn()
const messageErrorMock = vi.fn()
const renderableImage = ref<string | null>('blob:preview')
const renderableLoading = ref(false)

vi.mock('../EditorContextProvider.vue', () => ({
  useEditorCtx: () => ({ state: { history: {}, genState: { spriteResources: { adopt: adoptMock } } } })
}))

vi.mock('@/utils/img-rendering', () => ({
  useRenderableImageUrl: () => [renderableImage, renderableLoading]
}))

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useMessage: () => ({ error: messageErrorMock, success: vi.fn(), info: vi.fn(), warning: vi.fn() }),
  useConfirmDialog: () => vi.fn().mockResolvedValue(undefined)
}))

function setupDraft(type: 'costume' | 'animation' = 'costume') {
  const project = makeSpxProject()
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
  const draft = new SpriteResourceGen(gen)
  const wrapper = mount(
    { render: () => h(UIConfigProvider, null, { default: () => h(SpriteResourceGenDetail, { draft }) }) },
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
    draft.dispose()
    project.dispose()
  })
  return { draft, gen, wrapper }
}

describe('SpriteResourceGenDetail', () => {
  beforeEach(() => {
    api.reset()
    mockSaveFile()
    adoptMock.mockReset()
    messageErrorMock.mockReset()
    renderableImage.value = 'blob:preview'
    renderableLoading.value = false
    vi.spyOn(fileHelpers, 'getImageSize').mockResolvedValue({ width: 512, height: 512 })
  })

  it('shows Generation failed and restores the previous version on Back after a failed retry', async () => {
    const { draft, wrapper } = setupDraft()
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()

    api.injectErrorOnce('subscribeTaskEvents', new Error('Network error'))
    await expect(draft.gen.generate()).rejects.toThrow('Network error')
    await flushPromises()

    expect(wrapper.text()).toContain('Generation failed')
    expect(wrapper.text()).not.toContain('Version 1')

    await wrapper
      .findAll('button')
      .find((b) => b.text().trim() === 'Back')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Version 1')
    expect(draft.hasMedia).toBe(true)
  })

  it('renders costume preview over CheckerboardBackground, locks settings while saving, and handles finish errors', async () => {
    const { draft, wrapper } = setupDraft()
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    renderableImage.value = null
    renderableLoading.value = true
    await flushPromises()

    expect(wrapper.findComponent(CheckerboardBackground).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'UIImg' }).props('loading')).toBe(true)

    // Lock settings container while finishState is running.
    let resolveCreate!: (c: Costume) => void
    vi.spyOn(Costume, 'create').mockImplementationOnce(
      () => new Promise<Costume>((resolve) => (resolveCreate = resolve))
    )
    const saving = draft.gen.finish()
    await flushPromises()
    expect(wrapper.find('costume-settings-input-stub').element.parentElement!.hasAttribute('inert')).toBe(true)
    const created = new Costume('cape', mockFile('cape.png'))
    vi.spyOn(created, 'autoFit').mockResolvedValue()
    resolveCreate(created)
    await saving
    draft.gen.resetFinishState()

    // Inline error surface on finish failure (no duplicate toast), silent on Cancelled, toast on stale-version error.
    adoptMock.mockImplementationOnce(async () => {
      vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Error('disk full'))
      return draft.gen.finish()
    })
    const applyBtn = wrapper.findAll('button').find((b) => b.text().trim() === 'Apply')!
    await applyBtn.trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(true)
    expect(messageErrorMock).not.toHaveBeenCalled()

    vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Cancelled('aborted'))
    await draft.gen.finish().catch(() => {})
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(false)

    draft.gen.resetFinishState()
    adoptMock.mockRejectedValueOnce(new DefaultException({ en: 'Changed', zh: '已变化' }))
    await applyBtn.trigger('click')
    await flushPromises()
    expect(messageErrorMock).toHaveBeenCalledOnce()
  })

  it('drives GenerationGameLoading across running and finished animation states', async () => {
    const { gen, wrapper } = setupDraft('animation')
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
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-visible')).toBe('false')
    expect(wrapper.find('.gen-game-loading-stub').attributes('data-completed')).toBe('true')
  })
})
