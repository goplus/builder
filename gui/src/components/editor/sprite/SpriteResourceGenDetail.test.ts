import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui')>()
  return {
    ...actual,
    useMessage: () => ({ error: messageErrorMock, success: vi.fn(), info: vi.fn(), warning: vi.fn() }),
    useConfirmDialog: () => vi.fn().mockResolvedValue(undefined)
  }
})

function setupDraft() {
  const project = makeSpxProject()
  const sprite = Sprite.create('Fox', '')
  sprite.addCostume(new Costume('default', mockFile('default.png')))
  project.addSprite(sprite)
  const gen = new CostumeGen(i18n, sprite, project, {
    settings: { name: 'cape', description: 'Red cape' }
  })
  const draft = new SpriteResourceGen(gen)
  return { project, sprite, gen, draft }
}

function mountDetail(draft: SpriteResourceGen) {
  return mount(
    {
      render: () => h(UIConfigProvider, null, { default: () => h(SpriteResourceGenDetail, { draft }) })
    },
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

  it('shows Generation failed and a Back button to restore the previous version on failed retry', async () => {
    const { draft } = setupDraft()
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    expect(draft.versions).toHaveLength(1)

    api.injectErrorOnce('subscribeTaskEvents', new Error('Network error'))
    await expect(draft.gen.generate()).rejects.toThrow('Network error')

    const wrapper = mountDetail(draft)
    expect(wrapper.text()).toContain('Generation failed')
    expect(wrapper.text()).not.toContain('Version 1')

    const backButton = wrapper.findAll('button').find((b) => b.text().trim() === 'Back')
    expect(backButton).toBeDefined()
    await backButton!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Version 1')
    expect(draft.hasMedia).toBe(true)
    wrapper.unmount()
  })

  it('keeps UIImg mounted while image URL is loading', async () => {
    const { draft } = setupDraft()
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    renderableImage.value = null
    renderableLoading.value = true

    const wrapper = mountDetail(draft)
    expect(wrapper.findComponent({ name: 'UIImg' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'UIImg' }).props('loading')).toBe(true)
    wrapper.unmount()
  })

  it('uses a single inline error surface when finish fails and omits blank UIError for Cancelled', async () => {
    const { draft } = setupDraft()
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()

    adoptMock.mockImplementationOnce(async () => {
      vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Error('disk full'))
      return draft.gen.finish()
    })
    const wrapper = mountDetail(draft)
    const applyBtn = wrapper.findAll('button').find((b) => b.text().trim() === 'Apply')!
    await applyBtn.trigger('click')
    await flushPromises()

    expect(draft.gen.finishState.status).toBe('failed')
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(true)
    expect(messageErrorMock).not.toHaveBeenCalled()

    // A cancelled finish should not render a blank UIError cover.
    vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Cancelled('aborted'))
    await draft.gen.finish().catch(() => {})
    await flushPromises()
    expect(draft.gen.finishState.status).toBe('failed')
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(false)

    // Non-finish adoption errors (e.g. stale version) surface via toast once.
    draft.gen.resetFinishState()
    adoptMock.mockRejectedValueOnce(new DefaultException({ en: 'Changed', zh: '已变化' }))
    await applyBtn.trigger('click')
    await flushPromises()
    expect(messageErrorMock).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('locks the settings container while finishState is running', async () => {
    const { draft } = setupDraft()
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()

    let resolveCreate!: (c: Costume) => void
    vi.spyOn(Costume, 'create').mockImplementationOnce(
      () =>
        new Promise<Costume>((resolve) => {
          resolveCreate = resolve
        })
    )
    const finishing = draft.gen.finish()
    const wrapper = mountDetail(draft)
    await flushPromises()

    const settingsHost = wrapper.find('costume-settings-input-stub').element.parentElement!
    expect(settingsHost.hasAttribute('inert')).toBe(true)

    const created = new Costume('cape', mockFile('cape.png'))
    vi.spyOn(created, 'autoFit').mockResolvedValue()
    resolveCreate(created)
    await finishing
    wrapper.unmount()
  })

  it('mounts GenerationGameLoading for animation generation across running and finished states', async () => {
    const project = makeSpxProject()
    const sprite = Sprite.create('Fox', '')
    const defaultCostume = new Costume('default', mockFile('default.png'))
    sprite.addCostume(defaultCostume)
    project.addSprite(sprite)
    const gen = new AnimationGen(i18n, sprite, project, {
      settings: { name: 'walk', description: 'Walking cycle' },
      referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
    })
    const draft = new SpriteResourceGen(gen)

    let releaseVideo!: () => void
    api.registerTaskHandler(TaskType.GenerateAnimationVideo, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => {
        releaseVideo = resolve
      })
      yield* defaultHandler()
    })

    const wrapper = mountDetail(draft)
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
    wrapper.unmount()
    draft.dispose()
    project.dispose()
  })
})
