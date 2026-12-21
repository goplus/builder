import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test' // Initializes page mocks before app modules load
import * as imgUtils from '@/utils/img'
import { TaskErrorReason, TaskEventType, TaskType } from '@/apis/aigc'
import * as assetApis from '@/apis/asset'
import * as cloud from '@/models/common/cloud'
import { fromText } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { mockSaveFile } from '@/models/game/gen/test-helpers'
import { Sprite } from '@/models/game/sprite'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'

const api = setupAigcMock()

function makeSvg(name: string, width: number, height: number, fill = 'blue') {
  return fromText(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`,
    { meta: { imgSize: { width, height } } }
  )
}

describe('in-place AI editing for costumes and backdrops', () => {
  setupPageTests()

  beforeEach(async () => {
    api.reset()
    await signIn()
    mockSaveFile()
    vi.spyOn(imgUtils, 'toPng').mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    vi.mocked(assetApis.listAssets).mockResolvedValue({ total: 0, data: [] })
    let seq = 0
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) => {
      seq += 1
      return fromText(
        `edited-${seq}.webp`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="green"/></svg>`,
        { meta: { universalUrl: url, imgSize: { width: 512, height: 512 } } }
      )
    })
  })

  it('edits a costume through multiple versions, navigates to Original, applies with size preservation, and supports Undo', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })

    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    const sprite = Sprite.create('Fox', '')
    const originalImg = makeSvg('idle.svg', 100, 100)
    const costume = new Costume('idle', originalImg, { bitmapResolution: 1, pivot: { x: 50, y: 80 } })
    sprite.addCostume(costume)
    project.addSprite(sprite)
    state.selectCostume(sprite.id, costume.id)

    await vi.waitFor(() => expect(wrapper.find('[aria-label="Ai edit entry"]').exists()).toBe(true))

    // Expand bottom bar and generate Version 1
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await wrapper.get('[aria-label="Costume edit instructions"] textarea').setValue('Add a red cape')
    await wrapper.get('[aria-label="Edit costume submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    expect(costume.img).toBe(originalImg)

    // Generate Version 2 iteratively
    await wrapper.get('[aria-label="Costume edit instructions"] textarea').setValue('Add golden crown')
    await wrapper.get('[aria-label="Edit costume submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 2'))

    // Navigate Version 2 -> Version 1 -> Original -> Version 1
    await wrapper.get('[aria-label="Previous version"]').trigger('click')
    expect(wrapper.text()).toContain('Version 1')
    await wrapper.get('[aria-label="Previous version"]').trigger('click')
    expect(wrapper.text()).toContain('Original')
    expect((wrapper.get('[aria-label="Apply edit"]').element as HTMLButtonElement).disabled).toBe(true)

    await wrapper.get('[aria-label="Next version"]').trigger('click')
    expect(wrapper.text()).toContain('Version 1')
    expect((wrapper.get('[aria-label="Apply edit"]').element as HTMLButtonElement).disabled).toBe(false)

    // Apply Version 1
    await wrapper.get('[aria-label="Apply edit"]').trigger('click')
    await vi.waitFor(() => expect(sprite.getCostumeEdit(costume.id)).toBeNull())
    expect(costume.img).not.toBe(originalImg)
    // Display size & pivot preserved from 100x100 -> 512x512
    expect(costume.bitmapResolution).toBeCloseTo(5.12)
    expect(costume.pivot.x).toBeCloseTo(50)
    expect(costume.pivot.y).toBeCloseTo(80)

    // Global undo restores original costume image and metrics
    await state.history.undo()
    await flushPromises()
    const restoredCostume = project.sprites.find((s) => s.id === sprite.id)!.costumes.find((c) => c.id === costume.id)!
    expect(restoredCostume.bitmapResolution).toBe(1)
    expect(restoredCostume.pivot).toEqual({ x: 50, y: 80 })
  })

  it('edits a backdrop, discards with confirmation, and applies a new edited version', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage panel"]').exists()).toBe(true), { timeout: 4000 })

    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    const originalImg = makeSvg('sky.svg', 480, 360, 'skyblue')
    const backdrop = new Backdrop('sky', originalImg, { bitmapResolution: 1, pivot: { x: 240, y: 180 } })
    project.stage.addBackdrop(backdrop)
    state.selectBackdrop(backdrop.id)

    await vi.waitFor(() => expect(wrapper.find('[aria-label="Ai edit entry"]').exists()).toBe(true))

    // Generate Version 1 for backdrop
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await wrapper.get('[aria-label="Backdrop edit instructions"] textarea').setValue('Make it sunset')
    await wrapper.get('[aria-label="Edit backdrop submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    expect(backdrop.img).toBe(originalImg)

    // Discard with confirmation dialog
    await wrapper.get('[aria-label="Discard edit"]').trigger('click')
    await vi.waitFor(() => {
      const confirmBtn = Array.from(document.body.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Discard changes'
      )
      expect(confirmBtn).toBeDefined()
      confirmBtn!.click()
    })
    await vi.waitFor(() => expect(project.stage.getBackdropEdit(backdrop.id)).toBeNull())
    expect(backdrop.img).toBe(originalImg)

    // Edit again and Apply
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await wrapper.get('[aria-label="Backdrop edit instructions"] textarea').setValue('Starry night')
    await wrapper.get('[aria-label="Edit backdrop submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))

    await wrapper.get('[aria-label="Apply edit"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.getBackdropEdit(backdrop.id)).toBeNull())
    expect(backdrop.img).not.toBe(originalImg)
  })

  it('shows failure state when generation fails and recovers cleanly via Back', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })

    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    const sprite = Sprite.create('Cat', '')
    const costume = new Costume('idle', makeSvg('cat.svg', 100, 100))
    sprite.addCostume(costume)
    project.addSprite(sprite)
    state.selectCostume(sprite.id, costume.id)

    api.registerTaskHandler(TaskType.GenerateCostume, async function* () {
      yield {
        type: TaskEventType.Failed,
        data: { error: { reason: TaskErrorReason.GenerationFailed, message: 'generation error' } }
      }
    })

    await vi.waitFor(() => expect(wrapper.find('[aria-label="Ai edit entry"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await wrapper.get('[aria-label="Costume edit instructions"] textarea').setValue('Add wings')
    await wrapper.get('[aria-label="Edit costume submit"]').trigger('click')

    await vi.waitFor(() => expect(wrapper.text()).toContain('Generation failed'))
    await wrapper.get('[aria-label="Previous version"]').trigger('click')
    expect(wrapper.text()).toContain('Original')
  })
})
