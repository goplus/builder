import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { makeAsset, mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test' // Initializes page mocks before app modules load
import { createI18n } from '@/utils/i18n'
import { TaskType } from '@/apis/aigc'
import { AssetType } from '@/apis/asset'
import * as assetApis from '@/apis/asset'
import * as cloud from '@/models/common/cloud'
import { fromText } from '@/models/common/file'
import { Costume } from '@/models/game/costume'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { mockSaveFile } from '@/models/game/gen/test-helpers'
import { Sprite } from '@/models/game/sprite'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'

const api = setupAigcMock()

function makeFoxSprite(size = 512) {
  const sprite = Sprite.create('Fox', '')
  const img = fromText('fox.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"/>`, {
    meta: { imgSize: { width: size, height: size } }
  })
  sprite.addCostume(new Costume('default', img))
  return sprite
}

describe('sprite generation', () => {
  setupPageTests()

  beforeEach(async () => {
    api.reset()
    await signIn()
    mockSaveFile()
    vi.mocked(assetApis.listAssets).mockResolvedValue({ total: 0, data: [] })
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('fox.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"/>', {
        meta: { universalUrl: url, imgSize: { width: 512, height: 512 } }
      })
    )
  })

  it('adds the chosen sprite, then generates, reviews and finishes a suggested costume in the editor', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    const get = (label: string) => wrapper.get(`[aria-label="${label}"]`)
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    await get('Sprites panel').get('[aria-label="Add"]').trigger('click')
    await get('Generate sprite').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprite generation modal"]').exists()).toBe(true))
    const modal = get('Sprite generation modal')
    await modal.get('textarea').setValue('A fox')
    const submit = modal.get('[aria-label="Submit"]')
    await submit.trigger('click')
    await vi.waitFor(() => expect(modal.get('textarea').element.value).toContain('Enriched'))
    await submit.trigger('click')
    await vi.waitFor(() => expect(modal.findAll('[aria-label="Sprite image item"] img')).toHaveLength(4))
    await modal.get('[aria-label="Sprite image item"]').trigger('click')
    await modal.get('[aria-label="Add sprite"]').trigger('click')

    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    await vi.waitFor(() => expect(project.sprites).toHaveLength(1))
    expect(state.spriteState?.selected.type).toBe('costumes')
    const [sprite] = project.sprites
    expect(sprite.costumes).toHaveLength(1)
    await vi.waitFor(() => expect(wrapper.findAll('[aria-label^="Costume generation item"]')).toHaveLength(2))
    await wrapper.get('[aria-label^="Costume generation item"]').trigger('click')
    await get('Costume generation settings').get('[aria-label="Submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    await get('Costume generation settings').get('[aria-label="Submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 2'))
    await get('Previous version').trigger('click')
    expect(wrapper.text()).toContain('Version 1')
    await get('Finish generation').trigger('click')
    await vi.waitFor(() => expect(sprite.costumes).toHaveLength(2))
    expect(sprite.defaultCostume?.name).toBe('costume-1')
    expect(wrapper.findAll('[aria-label^="Costume generation item"]')).toHaveLength(1)
  })

  it('keeps the code tab active and skips AI suggestions when using a library sprite from the generation modal', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="36"><rect width="48" height="36" fill="blue"/></svg>'
    const costumes = [
      {
        name: 'Idle',
        path: 'Idle.svg',
        x: 24,
        y: 18,
        faceRight: 0,
        bitmapResolution: 1,
        imageWidth: 48,
        imageHeight: 36
      }
    ]
    vi.mocked(assetApis.listAssets).mockResolvedValue({
      total: 1,
      data: [
        makeAsset('Spaceship', AssetType.Sprite, {
          'assets/sprites/Spaceship/index.json': `data:application/json,${encodeURIComponent(JSON.stringify({ costumes }))}`,
          'assets/sprites/Spaceship/Idle.svg': `data:image/svg+xml,${encodeURIComponent(svg)}`
        })
      ]
    })

    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    const get = (label: string) => wrapper.get(`[aria-label="${label}"]`)
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    await get('Sprites panel').get('[aria-label="Add"]').trigger('click')
    await get('Generate sprite').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprite generation modal"]').exists()).toBe(true))
    const modal = get('Sprite generation modal')
    await modal.get('textarea').setValue('Spaceship')
    await vi.waitFor(() => expect(modal.find('[title="Spaceship"]').exists()).toBe(true), { timeout: 2000 })
    await modal.get('[title="Spaceship"]').trigger('click')
    await modal.get('[aria-label="Use"]').trigger('click')

    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    await vi.waitFor(() => expect(project.sprites).toHaveLength(1))
    expect(project.sprites[0].name).toBe('Spaceship')
    expect(state.spriteState?.selected.type).toBe('code')
    expect(state.genState.spriteResources.gens).toHaveLength(0)
  })

  async function openSecondAnimationGen() {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    const sprite = makeFoxSprite()
    await state.history.doAction({ name: { en: 'Add sprite', zh: '添加精灵' } }, () => project.addSprite(sprite))
    state.selectSprite(sprite.id)
    const resources = state.genState.spriteResources
    const gens = [resources.addAnimation(sprite), resources.addAnimation(sprite)]
    for (const item of gens) {
      expect.assert(item.gen instanceof AnimationGen)
      await item.gen.generateVideo()
      item.gen.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    }
    await resources.finish(gens[0], state.history)
    await wrapper.get('[aria-label="Animations tab"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[aria-label^="Animation generation item"]')).toHaveLength(1))
    await wrapper.get('[aria-label^="Animation generation item"]').trigger('click')
    const detailName = () => wrapper.get('[aria-label^="Item detail"] h4').text()
    return { wrapper, sprite, detailName }
  }

  it('follows the selected animation through finish, undo and redo', async () => {
    const { wrapper, sprite, detailName } = await openSecondAnimationGen()
    const { state } = wrapper.getComponent(EditorContextProvider).props()
    const selection = state.spriteState!.animationsState
    const item = selection.selectedGen!
    const name = item.gen.name
    const firstName = sprite.animations[0].name
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(detailName()).toBe(name))
    await wrapper.get('[aria-label="Undo button"]').trigger('click')
    await vi.waitFor(() => expect(selection.selectedGen?.id).toBe(item.id))
    expect(wrapper.find('[aria-label="Finish generation"]').exists()).toBe(true)
    await wrapper.get('[aria-label="Redo button"]').trigger('click')
    await vi.waitFor(() => expect(detailName()).toBe(name))
    await wrapper.get('[aria-label="Animations management"]').get(`[title="${firstName}"]`).trigger('click')
    await wrapper.get('[aria-label="Undo button"]').trigger('click')
    await vi.waitFor(() => expect(selection.gens).toHaveLength(1))
    expect(detailName()).toBe(firstName)
    await wrapper.get('[aria-label="Redo button"]').trigger('click')
    await vi.waitFor(() => expect(selection.gens).toHaveLength(0))
    expect(detailName()).toBe(firstName)
  })

  it('keeps another animation selected while a generated animation is being finished', async () => {
    const { wrapper, sprite, detailName } = await openSecondAnimationGen()
    let extract = () => {}
    api.registerTaskHandler(TaskType.ExtractVideoFrames, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (extract = resolve))
      yield* defaultHandler()
    })
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    const [first] = sprite.animations
    await wrapper.get('[aria-label="Animations management"]').get(`[title="${first.name}"]`).trigger('click')
    await vi.waitFor(() => expect(detailName()).toBe(first.name))
    extract()
    await vi.waitFor(() => expect(sprite.animations).toHaveLength(2))
    await flushPromises()
    expect(detailName()).toBe(first.name)
  })

  it('returns from a costume generation to the current default costume without adding a history step', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    const sprite = makeFoxSprite(64)
    await state.history.doAction({ name: { en: 'Add sprite', zh: '添加精灵' } }, () => project.addSprite(sprite))
    await state.history.doAction({ name: { en: 'Move sprite', zh: '移动精灵' } }, () => sprite.setX(10))
    await state.history.undo()
    const currentSprite = project.sprites[0]
    state.selectSprite(currentSprite.id)
    state.genState.spriteResources.addCostume(currentSprite)
    await wrapper.get('[aria-label="Costumes tab"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label^="Costume generation item"]').exists()).toBe(true))
    await wrapper.get('[aria-label^="Costume generation item"]').trigger('click')
    expect(state.spriteState?.costumesState.selectedGen).not.toBeNull()
    await wrapper.get('[aria-label^="Costume item"]').trigger('click')
    await flushPromises()
    expect(state.spriteState?.costumesState.selectedGen).toBeNull()
    expect(state.spriteState?.costumesState.selected?.id).toBe(currentSprite.defaultCostume?.id)
    expect(state.history.getUndoAction()?.name.en).toBe('Add sprite')
    expect(state.history.getRedoAction()?.name.en).toBe('Move sprite')
  })

  it('resumes a saved legacy sprite in the original modal and prepares its costumes there', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    const legacy = new SpriteGen(createI18n({ lang: 'en' }), project, {
      settings: { name: 'Fox', description: 'A fox' }
    })
    await legacy.genImages()
    legacy.setImageIndex(0)
    state.genState.addSprite(legacy)
    await vi.waitFor(() => expect(wrapper.find('[aria-label^="Sprite generation item"]').exists()).toBe(true))
    await wrapper.get('[aria-label^="Sprite generation item"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Next"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Next"]').trigger('click')
    await vi.waitFor(() => expect(legacy.isPreparePhase).toBe(false))
    expect(legacy.costumes.length).toBeGreaterThan(1)
    expect(project.sprites).toHaveLength(0)
    expect(state.genState.spriteResources.gens).toHaveLength(0)
  })
})
