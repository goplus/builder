import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { h, ref } from 'vue'
import { createI18n } from '@/utils/i18n'
import { Cancelled, DefaultException } from '@/utils/exception'
import { initDayjs } from '@/setup/dayjs'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { TaskType } from '@/apis/aigc'
import * as fileHelpers from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { makeGameProject } from '@/models/game/common/test'
import { Costume } from '@/models/game/costume'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import { mockSaveFile } from '@/models/game/gen/test-helpers'
import type { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { UIConfigProvider } from '@/components/ui'
import CheckerboardBackground from './CheckerboardBackground.vue'
import SpriteResourceGenDetail from './SpriteResourceGenDetail.vue'

const api = setupAigcMock()
initDayjs()
const i18n = createI18n({ lang: 'en' })
const doActionMock = vi.fn((_action: unknown, fn: () => unknown) => fn())
const messageErrorMock = vi.fn()
const renderableImageElement = ref<HTMLImageElement | null>(null)
const renderableLoading = ref(false)
let activeProject: GameProject | null = null

vi.mock('../EditorContextProvider.vue', () => ({
  useEditorCtx: () => ({
    get project() {
      return activeProject!
    },
    state: {
      history: {
        doAction: doActionMock
      }
    }
  })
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
  activeProject = project
  const sprite = Sprite.create('Fox', '')
  const defaultCostume = new Costume('default', mockFile('default.png'))
  sprite.addCostume(defaultCostume)
  project.addSprite(sprite)
  const gen =
    type === 'costume'
      ? new CostumeGen({ settings: { name: 'cape', description: 'Red cape' } })
      : new AnimationGen({
          settings: { name: 'walk', description: 'Walking cycle' },
          referenceCostumeId: defaultCostume.id
        })
  if (gen instanceof CostumeGen) sprite.addCostumeGen(gen)
  else sprite.addAnimationGen(gen)
  const wrapper = mount(
    { render: () => h(UIConfigProvider, null, { default: () => h(SpriteResourceGenDetail, { gen }) }) },
    {
      global: {
        plugins: [i18n],
        directives: { radar: {} },
        stubs: {
          CostumeSettingsInput: true,
          AnimationSettingsInput: true,
          AnimationVideoPreview: true,
          GenLoading: {
            props: { visible: { type: Boolean, default: true }, cover: Boolean },
            template: '<div class="gen-loading-stub" :data-visible="visible"><slot /></div>'
          }
        }
      }
    }
  )
  onTestFinished(() => {
    wrapper.unmount()
    project.dispose()
    activeProject = null
  })
  return { gen, wrapper }
}

describe('SpriteResourceGenDetail', () => {
  beforeEach(() => {
    api.reset()
    mockSaveFile()
    doActionMock.mockReset()
    doActionMock.mockImplementation((_action: unknown, fn: () => unknown) => fn())
    messageErrorMock.mockReset()
    renderableImageElement.value = { src: 'blob:preview', naturalWidth: 512, naturalHeight: 512 } as HTMLImageElement
    renderableLoading.value = false
    vi.spyOn(fileHelpers, 'getImageSize').mockResolvedValue({ width: 512, height: 512 })
  })

  it('shows Generation failed and restores the previous version on Back after a failed retry', async () => {
    const { gen, wrapper } = setupGen()
    expect.assert(gen instanceof CostumeGen)
    await gen.generate()

    api.injectErrorOnce('subscribeTaskEvents', new Error('Network error'))
    await expect(gen.generate()).rejects.toThrow('Network error')
    await flushPromises()

    expect(wrapper.text()).toContain('Generation failed')
    expect(wrapper.text()).not.toContain('Version 1')

    await wrapper
      .findAll('button')
      .find((b) => b.text().trim() === 'Back')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Version 1')
    expect(gen.hasMedia).toBe(true)
  })

  it('renders costume preview on white, locks settings while saving, and handles finish errors', async () => {
    const { gen, wrapper } = setupGen()
    expect.assert(gen instanceof CostumeGen)
    await gen.generate()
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
    const saving = gen.finish()
    await flushPromises()
    expect(wrapper.find('costume-settings-input-stub').element.parentElement!.hasAttribute('inert')).toBe(true)
    const created = new Costume('cape', mockFile('cape.png'))
    vi.spyOn(created, 'autoFit').mockResolvedValue()
    resolveCreate(created)
    await saving
    gen.resetFinishState()

    // Inline error surface on finish failure (no duplicate toast), silent on Cancelled, toast on stale-version error.
    vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Error('disk full'))
    const finishBtn = wrapper.findAll('button').find((b) => b.text().trim() === 'Apply')!
    await finishBtn.trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(true)
    expect(messageErrorMock).not.toHaveBeenCalled()

    vi.spyOn(Costume, 'create').mockRejectedValueOnce(new Cancelled('aborted'))
    await gen.finish().catch(() => {})
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIError' }).exists()).toBe(false)

    gen.resetFinishState()
    vi.spyOn(Costume, 'create').mockResolvedValueOnce(created)
    doActionMock.mockRejectedValueOnce(new DefaultException({ en: 'changed', zh: '已变化' }))
    await finishBtn.trigger('click')
    await flushPromises()
    expect(messageErrorMock).toHaveBeenCalledWith('Failed to apply costume (changed)')
  })

  it('keeps GenLoading visible until the generated animation video is ready', async () => {
    const { gen, wrapper } = setupGen('animation')
    expect.assert(gen instanceof AnimationGen)

    let releaseVideo!: () => void
    api.registerTaskHandler(TaskType.GenerateAnimationVideo, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (releaseVideo = resolve))
      yield* defaultHandler()
    })

    expect(wrapper.find('.gen-loading-stub').attributes('data-visible')).toBe('false')

    const generating = gen.generateVideo()
    await api.waitForTaskCount(1)
    await flushPromises()
    expect(wrapper.find('.gen-loading-stub').attributes('data-visible')).toBe('true')
    expect(wrapper.find('.gen-loading-stub').text()).toContain('Generating an animation...')

    releaseVideo()
    await generating
    await flushPromises()
    expect(wrapper.find('.gen-loading-stub').attributes('data-visible')).toBe('true')

    const video = wrapper.getComponent({ name: 'AnimationVideoPreview' })
    video.vm.$emit('ready')
    await flushPromises()
    expect(wrapper.find('.gen-loading-stub').attributes('data-visible')).toBe('false')
    const preview = video.element.parentElement!
    expect(preview.style.width).toBe('422px')
    expect(preview.style.height).toBe('480px')
  })
})
