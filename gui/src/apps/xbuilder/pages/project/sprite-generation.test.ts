import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FS } from '@/models/common/fs'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { makeAsset, mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test' // Initializes page mocks before app modules load
import * as imgUtils from '@/utils/img'
import { TaskType } from '@/apis/aigc'
import * as assetApis from '@/apis/asset'
import { AssetType } from '@/apis/asset'
import * as cloud from '@/models/common/cloud/file'
import { fromText } from '@/models/common/file'
import { Costume } from '@/models/game/costume'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { mockSaveFile } from '@/models/game/gen/test-helpers'
import { Sprite } from '@/models/game/sprite'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'

const api = setupAigcMock()

function makeFoxSprite(size = 512) {
  const sprite = Sprite.create('Fox', '')
  const img = fromText('fox.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"/>`, {
    meta: { imgSize: { width: size, height: size } }
  })
  sprite.addCostume(new Costume(new FS(), 'default', img))
  return sprite
}

describe('sprite generation', () => {
  setupPageTests()

  beforeEach(async () => {
    api.reset()
    await signIn()
    mockSaveFile()
    vi.spyOn(imgUtils, 'toPng').mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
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

    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project } = state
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

    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project } = state
    await vi.waitFor(() => expect(project.sprites).toHaveLength(1))
    expect(project.sprites[0].name).toBe('Spaceship')
    expect(state.spriteState?.selected.type).toBe('code')
    expect(project.sprites[0].costumeGens).toHaveLength(0)
    expect(project.sprites[0].animationGens).toHaveLength(0)
  })

  async function openSecondAnimationGen() {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project } = state
    const sprite = makeFoxSprite()
    await state.history.doAction({ name: { en: 'Add sprite', zh: '添加精灵' } }, () => project.addSprite(sprite))
    state.selectSprite(sprite.id)
    const gens = [
      new AnimationGen({ settings: { name: 'animation1' }, referenceCostumeId: sprite.defaultCostume?.id }),
      new AnimationGen({ settings: { name: 'animation2' }, referenceCostumeId: sprite.defaultCostume?.id })
    ]
    for (const gen of gens) {
      sprite.addAnimationGen(gen)
      await state.genState.generate(gen)
      gen.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    }
    const firstAnimation = await state.genState.finish(gens[0], { id: gens[0].id })
    await state.history.doAction({ name: { en: 'Add animation', zh: '添加动画' } }, () => {
      sprite.removeAnimationGen(gens[0].id)
      sprite.addAnimation(firstAnimation)
    })
    await wrapper.get('[aria-label="Animations tab"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.findAll('[aria-label^="Animation generation item"]')).toHaveLength(1))
    await wrapper.get('[aria-label^="Animation generation item"]').trigger('click')
    const detailName = () => wrapper.get('[aria-label^="Item detail"] h4').text()
    return { wrapper, sprite, detailName }
  }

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

  it('resumes a saved legacy sprite in the original modal and prepares its costumes there', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const { project } = wrapper.getComponent(GameEditorStateProvider).props('state')
    const legacy = new SpriteGen(project, {
      settings: { name: 'Fox', description: 'A fox' }
    })
    await legacy.genImages('en')
    legacy.setImageIndex(0)
    project.addSpriteGen(legacy)
    await vi.waitFor(() => expect(wrapper.find('[aria-label^="Sprite generation item"]').exists()).toBe(true))
    await wrapper.get('[aria-label^="Sprite generation item"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Next"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Next"]').trigger('click')
    await vi.waitFor(() => expect(legacy.isPreparePhase).toBe(false))
    expect(legacy.costumes.length).toBeGreaterThan(1)
    expect(project.sprites).toHaveLength(0)
  })
})
