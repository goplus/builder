import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ArtStyle, Perspective, SpriteCategory } from '@/apis/common'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { TaskStatus, TaskType } from '@/apis/aigc'
import * as imgHelpers from '@/utils/img'
import * as fileHelpers from '@/models/common/file'
import * as cloud from '@/models/common/cloud/file'
import { sndFiles } from '@/models/common/test'
import { CollisionShapeType, RotationStyle, State } from '../sprite'
import { GenState } from '@/components/editor/game/editor-state/gen'
import { makeGameProject } from '../common/test'
import type { CostumeGen } from './costume-gen'
import type { AnimationGen } from './animation-gen'
import { SpriteGen } from './sprite-gen'
import { blockFirstTask, injectTaskNotFound, mockSaveFile } from './test-helpers'
import { mockFile } from '../../common/test'

const aigcMock = setupAigcMock()
// TODO: Consider replacing this spy by pre-filling file.meta.imgSize in test fixtures.
vi.spyOn(fileHelpers, 'getImageSize').mockReturnValue(Promise.resolve({ width: 512, height: 512 }))

async function finishCostumeGen(name: string, gen: CostumeGen, genState: GenState) {
  gen.setSettings({
    description: `Updated description for ${name}`
  })
  expect(gen.settings.description).toBe(`Updated description for ${name}`)
  await genState.generate(gen)
  return genState.finish(gen)
}

async function finishAnimationGen(name: string, gen: AnimationGen, genState: GenState) {
  gen.setSettings({
    description: `Updated description for ${name}`
  })
  expect(gen.settings.description).toBe(`Updated description for ${name}`)
  await genState.generate(gen)
  gen.setFramesConfig({
    startTime: 0,
    duration: 1000,
    interval: 300
  })
  return genState.finish(gen)
}

describe('SpriteGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    mockSaveFile()
  })

  it('should work well', async () => {
    const project = makeGameProject()

    // Create SpriteGen with initial input
    const gen = new SpriteGen(project, 'A brave knight')
    expect(gen.settings.description).toBe('A brave knight')
    expect(gen.enrichState.status).toBe('initial')
    expect(gen.contentPreparingState.status).toBe('initial')

    // Enrich settings based on input
    const enriched = gen.enrich('en')
    expect(gen.enrichState.status).toBe('running')
    await enriched
    expect(gen.enrichState.status).toBe('finished')
    expect(gen.enrichState.result).toEqual({
      name: 'EnrichedSprite',
      category: SpriteCategory.Unspecified,
      description: 'Enriched description for A brave knight',
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified
    })
    expect(gen.settings).toEqual({
      name: 'EnrichedSprite',
      category: SpriteCategory.Unspecified,
      description: 'Enriched description for A brave knight',
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified
    })

    // User updates some settings
    gen.setSettings({
      name: 'UpdatedSprite',
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.AngledTopDown,
      description: 'Updated description for A brave knight'
    })
    expect(gen.settings).toEqual({
      name: 'UpdatedSprite',
      category: SpriteCategory.Unspecified,
      description: 'Updated description for A brave knight',
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.AngledTopDown
    })

    const images = await gen.genImages('en')
    expect(gen.imagesGenState.status).toBe('finished')
    expect(images.length).toBe(4)
    gen.setImageIndex(0)
    expect(gen.image).toBe(images[0])

    // Prepare sprite content
    const prepared = gen.prepareContent('en')
    expect(gen.contentPreparingState.status).toBe('running')
    await prepared
    expect(gen.contentPreparingState.status).toBe('finished')
    expect(gen.costumes.length).toBe(3)
    expect(gen.costumes[0].settings.name).toBe('default')
    expect(gen.costumes[0].settings.description).toBe('Updated description for A brave knight')
    expect(gen.costumes[1].settings.name).toBe('costume-1')
    expect(gen.costumes[1].settings.description).toBe('A costume for UpdatedSprite')
    expect(gen.costumes[2].settings.name).toBe('costume-2')
    expect(gen.costumes[2].settings.description).toBe('Another costume for UpdatedSprite')
    expect(gen.animations.length).toBe(2)
    expect(gen.animations[0].settings.name).toBe('walk')
    expect(gen.animations[0].settings.description).toBe('A walking animation for UpdatedSprite')
    expect(gen.animations[1].settings.name).toBe('jump')
    expect(gen.animations[1].settings.description).toBe('A jumping animation for UpdatedSprite')

    project.addSpriteGen(gen)
    const genState = new GenState(project)

    // Generate and finish other costumes and animations
    const costume1Gen = gen.costumes[1]
    await finishCostumeGen('Costume 1', costume1Gen, genState)

    const costume2Gen = gen.costumes[2]
    await finishCostumeGen('Costume 2', costume2Gen, genState)

    const animationWalkGen = gen.animations[0]
    await finishAnimationGen('walk', animationWalkGen, genState)

    const animationJumpGen = gen.animations[1]
    await finishAnimationGen('jump', animationJumpGen, genState)
    genState.dispose()

    // Finish the whole sprite generation
    const sprite = await gen.finish()
    expect(sprite.name).toBe('UpdatedSprite')
    expect(sprite.assetMetadata?.description).toBe('Updated description for A brave knight')
    expect(sprite.assetMetadata?.extraSettings).toEqual({
      category: SpriteCategory.Unspecified,
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.AngledTopDown
    })
    expect(sprite.costumes.length).toBe(3)
    expect(sprite.costumes[0].name).toBe('default')
    expect(sprite.costumes[0].pivot).toEqual({ x: 128, y: 128 })
    expect(sprite.costumes[1].name).toBe('costume-1')
    expect(sprite.costumes[1].pivot).toEqual({ x: 128, y: 128 })
    expect(sprite.costumes[2].name).toBe('costume-2')
    expect(sprite.costumes[2].pivot).toEqual({ x: 128, y: 128 })
    expect(sprite.animations.length).toBe(2)
    expect(sprite.animations[0].name).toBe('walk')
    expect(sprite.animations[1].name).toBe('jump')
    expect(sprite.getAnimationBoundStates(sprite.animations[0].id)).toEqual([State.Default])
    expect(sprite.getAnimationBoundStates(sprite.animations[1].id)).toEqual([State.Step])
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.None)
  })

  it('should validate sprite name when parent is set', () => {
    const project = makeGameProject()

    const gen1 = new SpriteGen(project, {
      settings: { name: 'Knight' }
    })
    project.addSpriteGen(gen1)

    const gen2 = new SpriteGen(project, {
      settings: { name: 'Wizard' }
    })
    project.addSpriteGen(gen2)

    // Should throw when trying to set a name that conflicts with another gen in the same project
    expect(() => gen2.setName('Knight')).toThrow()

    // Should allow setting a unique name
    gen2.setName('Archer')
    expect(gen2.settings.name).toBe('Archer')
  })

  it('should handle errors and retry successfully', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')

    // First enrich attempt fails
    aigcMock.injectErrorOnce('enrichSpriteSettings', new Error('Network error'))
    await expect(gen.enrich('en')).rejects.toThrow('Network error')
    expect(gen.enrichState.status).toBe('failed')

    // Retry enrich and succeed
    await gen.enrich('en')
    expect(gen.enrichState.status).toBe('finished')

    // First genImages attempt fails
    aigcMock.injectErrorOnce('subscribeTaskEvents', new Error('Task processing error'))
    await expect(gen.genImages('en')).rejects.toThrow('Task processing error')
    expect(gen.imagesGenState.status).toBe('failed')

    // Retry genImages and succeed
    await gen.genImages('en')
    expect(gen.imagesGenState.status).toBe('finished')
  })

  it('should use default costume as default reference for animations', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')
    await gen.enrich('en')
    await gen.genImages('en')
    gen.setImageIndex(0)
    await gen.prepareContent('en')
    expect(gen.animations[0].referenceCostume).toBe(gen.defaultCostume!.result)
  })

  it('should throw error when preparing content without image', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')

    await gen.enrich('en')

    // Try to prepare content without generating images first
    await expect(gen.prepareContent('en')).rejects.toThrow('image expected')
  })

  it('should allow multiple enrichments', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'First description')

    await gen.enrich('en')
    expect(gen.enrichState.result?.description).toContain('First description')

    gen.setSettings({ description: 'Second description' })
    await gen.enrich('en')
    expect(gen.enrichState.result?.description).toContain('Second description')
  })

  it('should forward ui language to enrich and sprite content apis', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')

    await gen.enrich('zh')
    expect(vi.mocked(aigcMock.enrichSpriteSettings).mock.calls.at(-1)?.[3]).toBe('zh')

    await gen.genImages('zh')
    gen.setImageIndex(0)
    await gen.prepareContent('zh')
    expect(vi.mocked(aigcMock.generateSpriteContentSettings).mock.calls.at(-1)?.[1]).toBe('zh')
  })

  it('should allow multiple image generations', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')

    await gen.enrich('en')

    const firstBatch = await gen.genImages('en')
    expect(firstBatch.length).toBe(4)

    gen.setSettings({ artStyle: ArtStyle.FlatDesign })
    const secondBatch = await gen.genImages('en')
    expect(secondBatch.length).toBe(4)
    expect(secondBatch).not.toBe(firstBatch)
  })

  it('should track content preparing correctly', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')

    expect(gen.contentPreparingState.status).toBe('initial')

    await gen.enrich('en')
    await gen.genImages('en')
    gen.setImageIndex(0)

    const prepared = gen.prepareContent('en')
    expect(gen.contentPreparingState.status).toBe('running')
    await prepared
    expect(gen.contentPreparingState.status).toBe('finished')
    expect(gen.costumes.length).toBe(3)
    expect(gen.animations.length).toBe(2)
  })

  it('should cancel running image generation', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')
    const tasks = aigcMock.tasks

    const genImagesPromise = gen.genImages('en')
    await aigcMock.waitForTaskCount(1)
    await gen.cancel()

    await expect(genImagesPromise).rejects.toThrow('cancelled')
    const lastRecord = Array.from(tasks.values()).at(-1)
    expect(lastRecord?.task.status).toBe(TaskStatus.Cancelled)
  })

  it('should cancel running costume and animation generations', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, 'A test sprite')
    project.addSpriteGen(gen)
    const genState = new GenState(project)
    const tasks = aigcMock.tasks

    await gen.enrich('en')
    await gen.genImages('en')
    gen.setImageIndex(0)
    await gen.prepareContent('en')

    const costumeGen = gen.costumes[1]
    const animationGen = gen.animations[0]
    const taskCountBefore = tasks.size

    const costumePromise = genState.generate(costumeGen)
    const animationPromise = genState.generate(animationGen)
    await aigcMock.waitForTaskCount(taskCountBefore + 2)
    await Promise.all([gen.cancel(), genState.cancelSpriteGen(gen)])

    await expect(costumePromise).rejects.toThrow('cancelled')
    await expect(animationPromise).rejects.toThrow('cancelled')

    const newRecords = Array.from(tasks.values()).slice(taskCountBefore)
    expect(newRecords.length).toBe(2)
    expect(newRecords.every((r) => r.task.status === TaskStatus.Cancelled)).toBe(true)
    genState.dispose()
  })

  it('should set rotation style based on perspective', async () => {
    const project = makeGameProject()

    // Test SideScrolling perspective -> LeftRight rotation style
    const gen1 = new SpriteGen(project, 'A test sprite')
    await gen1.enrich('en')
    gen1.setSettings({ perspective: Perspective.SideScrolling })
    await gen1.genImages('en')
    gen1.setImageIndex(0)
    await gen1.prepareContent('en')
    const sprite1 = await gen1.finish()
    expect(sprite1.rotationStyle).toBe(RotationStyle.LeftRight)

    // Test AngledTopDown perspective -> LeftRight rotation style
    const gen2 = new SpriteGen(project, 'Another sprite')
    await gen2.enrich('en')
    gen2.setSettings({ name: 'Sprite2', perspective: Perspective.AngledTopDown })
    await gen2.genImages('en')
    gen2.setImageIndex(0)
    await gen2.prepareContent('en')
    const sprite2 = await gen2.finish()
    expect(sprite2.rotationStyle).toBe(RotationStyle.LeftRight)

    // Test Unspecified perspective -> Normal rotation style
    const gen3 = new SpriteGen(project, 'Third sprite')
    await gen3.enrich('en')
    gen3.setSettings({ name: 'Sprite3', perspective: Perspective.Unspecified })
    await gen3.genImages('en')
    gen3.setImageIndex(0)
    await gen3.prepareContent('en')
    const sprite3 = await gen3.finish()
    expect(sprite3.rotationStyle).toBe(RotationStyle.Normal)
  })

  it('should infer feet pivot for generated character sprites', async () => {
    const getContentBoundingRect = vi.spyOn(imgHelpers, 'getContentBoundingRect').mockResolvedValue({
      x: 10,
      y: 8,
      width: 20,
      height: 30
    })
    const toNativeFile = vi
      .spyOn(fileHelpers, 'toNativeFile')
      .mockResolvedValue(new File(['sprite'], 'sprite.png', { type: 'image/png' }))

    try {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave runner')

      await gen.enrich('en')
      gen.setSettings({
        name: 'Runner',
        category: SpriteCategory.Character,
        perspective: Perspective.SideScrolling
      })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')

      project.addSpriteGen(gen)
      const genState = new GenState(project)
      for (const costumeGen of gen.costumes.slice(1)) {
        await finishCostumeGen(costumeGen.name, costumeGen, genState)
      }
      for (const animationGen of gen.animations) {
        await finishAnimationGen(animationGen.name, animationGen, genState)
      }
      genState.dispose()

      const sprite = await gen.finish()
      expect(getContentBoundingRect).toHaveBeenCalledTimes(1)
      expect(toNativeFile).toHaveBeenCalledTimes(1)
      expect(sprite.defaultCostume?.pivot).toEqual({ x: 10, y: 19 })
      expect(sprite.costumes.map((costume) => costume.pivot)).toEqual([
        { x: 10, y: 19 },
        { x: 10, y: 19 },
        { x: 10, y: 19 }
      ])
      for (const animation of sprite.animations) {
        expect(animation.costumes.every((costume) => costume.pivot.x === 10 && costume.pivot.y === 19)).toBe(true)
      }
    } finally {
      toNativeFile.mockRestore()
      getContentBoundingRect.mockRestore()
    }
  })

  describe('export/load', () => {
    function getPreviewSpriteContentSnapshot(gen: SpriteGen) {
      const previewSprite = gen.previewSprite
      return {
        costumes: previewSprite.costumes
          .map((c) => ({ id: c.id, name: c.name }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        animations: previewSprite.animations
          .map((a) => ({
            id: a.id,
            name: a.name,
            boundStates: previewSprite
              .getAnimationBoundStates(a.id)
              .slice()
              .sort((a1, a2) => a1.localeCompare(a2))
          }))
          .sort((a, b) => a.id.localeCompare(b.id))
      }
    }

    async function assertExportLoad(gen: SpriteGen) {
      const project = makeGameProject()
      const rawFiles = gen.export()
      const files = sndFiles(rawFiles)
      const loaded = await SpriteGen.load(gen.name, project, files)
      assertSpriteGenEqual(gen, loaded)
      return loaded
    }

    function assertSpriteGenEqual(original: SpriteGen, loaded: SpriteGen) {
      expect(loaded.id).toBe(original.id)
      expect(loaded.settings).toEqual(original.settings)
      expect(loaded.imageIndex).toBe(original.imageIndex)
      expect(loaded.enrichState.status).toBe(original.enrichState.status)
      if (original.enrichState.status === 'finished') {
        expect(loaded.enrichState.result).toEqual(original.enrichState.result)
      }
      expect(loaded.imagesGenState.status).toBe(original.imagesGenState.status)
      expect(loaded.contentPreparingState.status).toBe(original.contentPreparingState.status)
      expect(loaded.costumes.length).toBe(original.costumes.length)
      expect(loaded.animations.length).toBe(original.animations.length)
      for (let i = 0; i < original.costumes.length; i++) {
        expect(loaded.costumes[i].id).toBe(original.costumes[i].id)
        expect(loaded.costumes[i].settings).toEqual(original.costumes[i].settings)
      }
      for (let i = 0; i < original.animations.length; i++) {
        expect(loaded.animations[i].id).toBe(original.animations[i].id)
        expect(loaded.animations[i].settings).toEqual(original.animations[i].settings)
      }
    }

    it('should export and load initial state', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      gen.setSettings({ name: 'Knight' })
      await assertExportLoad(gen)
    })

    it('should export and load after enrich', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      await assertExportLoad(gen)
    })

    it('should export and load after genImages', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      await gen.genImages('en')
      gen.setImageIndex(2)
      const loaded = await assertExportLoad(gen)
      expect(loaded.imageIndex).toBe(2)
      expect(loaded.imagesGenState.status).toBe('finished')
      expect(loaded.imagesGenState.result?.length).toBe(4)
    })

    it('should export and load after prepareContent', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')
      const loaded = await assertExportLoad(gen)
      expect(loaded.contentPreparingState.status).toBe('finished')
      expect(loaded.costumes.length).toBe(3)
      expect(loaded.animations.length).toBe(2)
    })

    it('should export and load with selectedItem', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')
      gen.setSelectedItem({ type: 'costume', id: gen.costumes[1].id })
      const loaded = await assertExportLoad(gen)
      expect(loaded.selectedItem).toEqual({ type: 'costume', id: gen.costumes[1].id })
    })

    it('should export and load with finished costumes and animations', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')

      project.addSpriteGen(gen)
      const genState = new GenState(project)
      await finishCostumeGen('Costume 1', gen.costumes[1], genState)
      await finishAnimationGen('walk', gen.animations[0], genState)

      const loaded = await assertExportLoad(gen)
      expect(loaded.costumes[1].result).not.toBeNull()
      expect(loaded.costumes[1].result!.name).toBe(gen.costumes[1].result!.name)
      expect(loaded.animations[0].result).not.toBeNull()
      expect(loaded.animations[0].result!.name).toBe(gen.animations[0].result!.name)
      genState.dispose()
    })

    it('should keep previewSprite costumes and animations after export and load', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')

      project.addSpriteGen(gen)
      const genState = new GenState(project)
      await finishCostumeGen('Costume 1', gen.costumes[1], genState)
      await finishAnimationGen('walk', gen.animations[0], genState)
      await flushPromises()
      genState.dispose()

      const originalSnapshot = getPreviewSpriteContentSnapshot(gen)
      const loaded = await assertExportLoad(gen)
      await flushPromises()
      const loadedSnapshot = getPreviewSpriteContentSnapshot(loaded)

      expect(loadedSnapshot).toEqual(originalSnapshot)
    })

    it('should restore animation referenceCostume after export and load', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')

      const loaded1 = await assertExportLoad(gen)
      expect(loaded1.animations[0].referenceCostume).toBe(loaded1.defaultCostume!.result)

      project.addSpriteGen(gen)
      const genState = new GenState(project)
      const targetCostumeGen = gen.costumes[1]
      await finishCostumeGen('Costume 1', targetCostumeGen, genState)
      genState.dispose()
      gen.animations[0].setReferenceCostume(targetCostumeGen.result!.id)
      expect(gen.animations[0].referenceCostume).toBe(targetCostumeGen.result)

      const loaded2 = await assertExportLoad(gen)
      expect(loaded2.animations[0].referenceCostume).toBe(loaded2.costumes[1].result)
    })

    it('should export and load full finished state', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({
        name: 'Knight',
        artStyle: ArtStyle.FlatDesign,
        perspective: Perspective.AngledTopDown
      })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')

      project.addSpriteGen(gen)
      const genState = new GenState(project)
      for (const c of gen.costumes.slice(1)) {
        await finishCostumeGen(c.name, c, genState)
      }
      for (const a of gen.animations) {
        await finishAnimationGen(a.name, a, genState)
      }
      genState.dispose()

      const loaded = await assertExportLoad(gen)
      expect(loaded.costumes.every((c) => c.result != null)).toBe(true)
      expect(loaded.animations.every((a) => a.result != null)).toBe(true)
    })

    it('should not have file path conflicts between nested costume and animation gens', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })
      await gen.genImages('en')
      gen.setImageIndex(0)
      await gen.prepareContent('en')

      project.addSpriteGen(gen)
      const genState = new GenState(project)
      await finishCostumeGen('Costume 1', gen.costumes[1], genState)
      await finishAnimationGen('walk', gen.animations[0], genState)
      genState.dispose()

      const files = gen.export()
      const filePaths = Object.keys(files)
      const uniquePaths = new Set(filePaths)
      expect(filePaths.length).toBe(uniquePaths.size)
    })

    it('should export and load with genImages task running', async () => {
      const project = makeGameProject()
      const gen = new SpriteGen(project, 'A brave knight')
      await gen.enrich('en')
      gen.setSettings({ name: 'Knight' })

      const genImagesPromise = gen.genImages('en')
      await aigcMock.waitForTaskCount(1)

      const rawFiles = gen.export()
      const files = sndFiles(rawFiles)

      const loadProject = makeGameProject()
      const loaded = await SpriteGen.load(gen.name, loadProject, files)
      expect(loaded.imagesGenState.status).toBe('running')

      await genImagesPromise
      await flushPromises()
      expect(gen.imagesGenState.status).toBe('finished')
      expect(loaded.imagesGenState.status).toBe('finished')
      expect(loaded.imagesGenState.result?.length).toBe(gen.imagesGenState.result?.length)
    })

    it('should loadAll from exported files', async () => {
      const project = makeGameProject()

      const gen1 = new SpriteGen(project, 'A brave knight')
      await gen1.enrich('en')
      gen1.setSettings({ name: 'Knight' })
      await gen1.genImages('en')
      gen1.setImageIndex(0)

      const gen2 = new SpriteGen(project, 'A wise wizard')
      await gen2.enrich('en')
      gen2.setSettings({ name: 'Wizard' })

      const allFiles = { ...gen1.export(), ...gen2.export() }
      const files = sndFiles(allFiles)

      const loadedGens = await SpriteGen.loadAll(makeGameProject(), files)
      expect(loadedGens.length).toBe(2)

      const loadedNames = loadedGens.map((g) => g.name).sort()
      expect(loadedNames).toEqual(['Knight', 'Wizard'])

      const loadedKnight = loadedGens.find((g) => g.name === 'Knight')!
      expect(loadedKnight.imagesGenState.status).toBe('finished')
      expect(loadedKnight.imagesGenState.result?.length).toBe(4)
      expect(loadedKnight.imageIndex).toBe(0)

      const loadedWizard = loadedGens.find((g) => g.name === 'Wizard')!
      expect(loadedWizard.enrichState.status).toBe('finished')
      expect(loadedWizard.imagesGenState.status).toBe('initial')
    })
  })

  it.each(['cancel', 'dispose', 'cancel-and-dispose'])(
    'does not generate after %s during reference upload',
    async (action) => {
      let resolveUpload!: (url: string) => void
      const upload = new Promise<string>((resolve) => {
        resolveUpload = resolve
      })
      const saveFile = vi.spyOn(cloud, 'saveFile').mockReturnValueOnce(upload)
      const gen = new SpriteGen(makeGameProject(), { referenceImage: mockFile('reference.png') })
      const pending = gen.genImages('en').catch((error) => error)
      await flushPromises()

      if (action !== 'dispose') await gen.cancel()
      if (action !== 'cancel') gen.dispose()
      expect(saveFile.mock.calls[0][1]?.signal?.aborted).toBe(true)
      resolveUpload('kodo://mock-bucket/reference.png')

      expect(await pending).toBeInstanceOf(Error)
      expect(aigcMock.tasks.size).toBe(0)
      if (action === 'cancel') {
        await gen.genImages('en')
        expect(gen.imagesGenState.status).toBe('finished')
        expect(aigcMock.tasks.size).toBe(1)
      }
      gen.dispose()
    }
  )

  it('loads generated sprite images when the local reference file is missing', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, {
      settings: { name: 'hero' },
      referenceImage: mockFile('reference.png')
    })
    await gen.genImages('en')
    const files = sndFiles(gen.export())
    const referencePath = Object.keys(files).find((path) => path.endsWith('/reference_image.png'))!
    expect(referencePath).toBeDefined()
    delete files[referencePath]
    const loaded = await SpriteGen.load(gen.name, project, files)
    expect(loaded.referenceImage).toBeNull()
    expect(loaded.imagesGenState.status).toBe('finished')
    expect(loaded.imagesGenState.result?.length).toBe(4)
    gen.dispose()
    loaded.dispose()
  })

  it('uses and persists a local reference image for default costume generation', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, { settings: { description: 'A test sprite with ref' } })

    const localFile = mockFile('reference.png')
    gen.setReferenceImage(localFile)
    expect(gen.referenceImage).toBe(localFile)

    await gen.genImages('en')
    const [taskRecord] = [...aigcMock.tasks.values()]
    expect(taskRecord.params).toMatchObject({
      settings: { referenceImageUrl: 'kodo://mock-bucket/reference.png' }
    })

    const rawConfig = gen.export()
    const files = sndFiles(rawConfig)
    const loadedGen = await SpriteGen.load(gen.name, project, files)
    expect(loadedGen.referenceImage?.name).toBe(localFile.name)
  })

  it('handles a missing restored image task and creates a new task on regenerate', async () => {
    const project = makeGameProject()
    const gen = new SpriteGen(project, { settings: { name: 'Hero', description: 'Brave knight' } })
    const release = blockFirstTask(aigcMock, TaskType.GenerateCostume)
    const pending = gen.genImages('en').catch(() => {})
    let loaded: SpriteGen | null = null
    try {
      await aigcMock.waitForTaskCount(1)
      await flushPromises()
      const [firstTaskId] = [...aigcMock.tasks.keys()]
      const files = sndFiles(gen.export())
      gen.dispose()

      injectTaskNotFound(aigcMock)
      loaded = await SpriteGen.load(gen.name, project, files)
      await vi.waitFor(() => expect(loaded!.imagesGenState.status).toBe('failed'))
      expect(loaded.imagesGenState.error?.userMessage?.zh).toBe('生成角色图片中断，请重试。')

      const images = await loaded.genImages('en')
      expect(aigcMock.cancelTask).not.toHaveBeenCalled()
      expect([...aigcMock.tasks.keys()]).toEqual([firstTaskId, expect.not.stringMatching(`^${firstTaskId}$`)])
      expect(images).toHaveLength(4)
    } finally {
      release()
      gen.dispose()
      loaded?.dispose()
      await pending
    }
  })
})
