import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest'
import * as exception from '@/utils/exception'
import { Cancelled, DefaultException } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import * as aigc from '@/apis/aigc'
import * as files from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { makeGameProject } from '@/models/game/common/test'
import { Costume } from '@/models/game/costume'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import { mockSaveFile } from '@/models/game/gen/test-helpers'
import { Sprite, State } from '@/models/game/sprite'
import { History } from '../common/history'
import { GenState } from './gen'

const api = setupAigcMock()
const i18n = createI18n({ lang: 'en' })

beforeEach(() => {
  api.reset()
  mockSaveFile()
  vi.spyOn(files, 'getImageSize').mockResolvedValue({ width: 512, height: 512 })
})

async function setup({ addToProject = true } = {}) {
  const project = makeGameProject()
  const state = new GenState(i18n, project)
  const sprite = Sprite.create('Fox', '')
  const defaultCostume = await Costume.create('default', mockFile('default.png'))
  await defaultCostume.autoFit()
  sprite.addCostume(defaultCostume)
  if (addToProject) project.addSprite(sprite)
  const history = new History(project)
  onTestFinished(() => {
    state.dispose()
    project.dispose()
  })
  return { project, state, sprite, history }
}

describe('SpriteResourceGens', () => {
  it('keeps suggested resources out of the project until finished with aligned pivot and bound states', async () => {
    const { sprite, state, history } = await setup()
    await state.spriteResources.suggest(sprite)
    expect(sprite.costumes).toHaveLength(1)
    expect(sprite.animations).toHaveLength(0)
    expect(state.spriteResources.gens.map((g) => g.gen.name)).toEqual(['costume-1', 'costume-2', 'walk', 'jump'])
    expect(
      state.spriteResources.gens.every((g) => g.suggested && g.gen.referenceCostume === sprite.defaultCostume)
    ).toBe(true)

    const item = state.spriteResources.gens[2]
    const animation = item.gen
    expect.assert(animation instanceof AnimationGen)
    await animation.generateVideo()
    animation.setFramesConfig({ startTime: 200, duration: 400, interval: 100 })
    sprite.defaultCostume!.setPivot({ x: 120, y: 170 })

    const finished = await state.spriteResources.finish(item, history)
    expect(sprite.animations[0]).toBe(finished)
    expect(sprite.animations[0].duration).toBe(0.4)
    expect(sprite.animations[0].costumes[0].pivot).toEqual({ x: 120, y: 170 })
    expect(sprite.getAnimationBoundStates(finished.id)).toEqual([State.Default])
    expect(state.spriteResources.gens).not.toContain(item)
  })

  it('persists costume versions outside game files, supports version navigation, and discards cleanly', async () => {
    const { project, state, sprite } = await setup()
    const original = state.spriteResources.addCostume(sprite)
    expect.assert(original.gen instanceof CostumeGen)
    original.gen.setSettings({ description: 'Red scarf' })
    await original.gen.generate()
    original.gen.setSettings({ description: 'Green scarf' })
    await original.gen.generate()

    const gameFiles = project.exportFiles()
    expect(Object.keys(gameFiles).some((path) => path.startsWith('gen/'))).toBe(false)
    const stored = state.export()
    await project.loadFiles(gameFiles)
    await state.load(stored)

    const item = state.spriteResources.gens[0]
    expect(item.id).toBe(original.id)
    expect(item.gen.sprite).toBe(project.sprites.find((s) => s.id === sprite.id))
    expect(item.index).toBe(1)

    item.select(0)
    expect(item.gen.settings.description).toBe('Red scarf')
    // The first version is the earliest selectable state; only discard returns to the empty input.
    item.previousVersion()
    item.select(-1)
    item.select(10)
    expect(item.index).toBe(0)
    expect(item.hasMedia).toBe(true)
    item.nextVersion()
    expect(item.index).toBe(1)
    item.select(0)

    expect.assert(item.gen instanceof CostumeGen)
    api.injectErrorOnce('subscribeTaskEvents', new Error('Disconnected'))
    await expect(item.gen.generate()).rejects.toThrow('Disconnected')
    expect(item.hasMedia).toBe(false)
    // previousVersion restores the selected version after a failed retry before stepping further back.
    item.previousVersion()
    expect(item.index).toBe(0)
    expect(item.hasMedia).toBe(true)

    item.gen.setSettings({ description: 'Blue scarf' })
    await item.gen.generate()
    expect(item.versions).toHaveLength(3)
    expect(item.index).toBe(2)

    item.discard()
    expect(item.hasMedia).toBe(false)
    expect(item.versions).toHaveLength(0)
  })

  it('applies the costume to the current sprite instance after an unrelated undo during finish', async () => {
    const { project, state, sprite, history } = await setup()
    const item = state.spriteResources.addCostume(sprite)
    expect.assert(item.gen instanceof CostumeGen)
    await item.gen.generate()
    const x = sprite.x
    await history.doAction({ name: { en: 'Move sprite', zh: '移动精灵' } }, () => sprite.setX(x + 20))
    vi.mocked(files.getImageSize).mockImplementationOnce(async () => {
      await history.undo()
      return { width: 512, height: 512 }
    })

    const costume = await state.spriteResources.finish(item, history)
    const current = project.sprites.find((s) => s.id === sprite.id)!
    expect(current).not.toBe(sprite)
    expect(current.x).toBe(x)
    expect(current.defaultCostume).toBe(costume)
    await history.undo()
    expect(state.spriteResources.gens.find((g) => g.id === item.id)?.versions).toHaveLength(1)
  })

  it.each([false, true])('handles undo during reference measurement (image replaced: %s)', async (replaceImage) => {
    const { project, state, sprite, history } = await setup()
    const reference = sprite.defaultCostume!
    const originalImage = reference.img
    reference.setBitmapResolution(4)
    reference.setPivot({ x: 80, y: 90 })
    const item = state.spriteResources.addCostume(sprite)
    expect.assert(item.gen instanceof CostumeGen)
    await item.gen.generate()
    const costume = await item.gen.finish()
    const center = costume.pivot
    await history.doAction({ name: { en: 'Change reference', zh: '修改参考造型' } }, () => {
      reference.setPivot({ x: 0, y: 0 })
      reference.setBitmapResolution(1)
      if (replaceImage) reference.setImg(costume.img)
    })
    vi.mocked(files.getImageSize)
      .mockClear()
      .mockImplementationOnce(async (image) => {
        await history.undo()
        return image === originalImage ? { width: 512, height: 512 } : { width: 120, height: 200 }
      })

    const finishing = state.spriteResources.finish(item, history)
    if (replaceImage) {
      await expect(finishing).rejects.toBeInstanceOf(DefaultException)
      expect(history.getUndoAction()).toBeNull()
      expect(item.gen.result ?? null).toBeNull()
    }
    const finished = replaceImage ? await state.spriteResources.finish(item, history) : await finishing
    expect.assert(finished instanceof Costume)
    expect(project.sprites.find((s) => s.id === sprite.id)!.defaultCostume).toBe(finished)
    expect(finished.pivot).toEqual({ x: center.x + 16, y: center.y + 26 })
  })

  it('rejects finishing a removed generation or a stale trim, and uses the updated trim on retry', async () => {
    const { state, sprite, history } = await setup()
    const removed = state.spriteResources.addCostume(sprite)
    expect.assert(removed.gen instanceof CostumeGen)
    await removed.gen.generate()
    const pendingRemove = state.spriteResources.finish(removed, history)
    state.spriteResources.remove(removed)
    await expect(pendingRemove).rejects.toBeInstanceOf(Cancelled)

    const item = state.spriteResources.addAnimation(sprite)
    expect.assert(item.gen instanceof AnimationGen)
    await item.gen.generateVideo()
    item.gen.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    const finishing = state.spriteResources.finish(item, history)
    item.gen.setFramesConfig({ startTime: 200, duration: 600, interval: 100 })
    await expect(finishing).rejects.toBeInstanceOf(DefaultException)
    expect(history.getUndoAction()).toBeNull()

    await state.spriteResources.finish(item, history)
    expect(sprite.animations[0].duration).toBe(0.6)
  })

  it('uses the pivot of the reference recorded on the selected version', async () => {
    const { state, sprite, history } = await setup()
    const originalReference = sprite.defaultCostume!
    const nextReference = originalReference.clone()
    sprite.addCostume(nextReference)
    originalReference.setPivot({ x: 160, y: 140 })
    nextReference.setPivot({ x: 30, y: 70 })

    const item = state.spriteResources.addAnimation(sprite)
    expect.assert(item.gen instanceof AnimationGen)
    item.gen.setReferenceCostume(originalReference.id)
    await item.gen.generateVideo()
    item.gen.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    item.gen.setReferenceCostume(nextReference.id)

    await state.spriteResources.finish(item, history)
    expect(sprite.animations[0].costumes[0].pivot).toEqual(originalReference.pivot)
  })

  it('retains versions and sibling edits across finish undo and redo', async () => {
    const { project, state, sprite, history } = await setup()
    const sibling = state.spriteResources.addAnimation(sprite)
    const item = state.spriteResources.addCostume(sprite)
    expect.assert(item.gen instanceof CostumeGen)
    await item.gen.generate()
    await item.gen.generate()

    await state.spriteResources.finish(item, history)
    await history.undo()
    expect(project.sprites.find((s) => s.id === sprite.id)!.costumes).toHaveLength(1)
    const restored = state.spriteResources.gens.find((v) => v.id === item.id)!
    expect(restored.versions).toHaveLength(2)
    expect(restored.gen.finishState.status).toBe('initial')
    restored.select(0)
    sibling.gen.setSettings({ description: 'Jump forward' })

    await history.redo()
    expect(state.spriteResources.gens).toEqual([sibling])
    await history.undo()
    expect(state.spriteResources.gens.find((v) => v.id === item.id)?.index).toBe(0)
    expect(sibling.gen.settings.description).toBe('Jump forward')
  })

  it('hides and omits generations while their sprite is undone, cancels in-flight tasks, and restores on redo/undo', async () => {
    const { project, state, sprite, history } = await setup({ addToProject: false })
    await history.doAction({ name: { en: 'Import sprite', zh: '导入精灵' } }, () => project.addSprite(sprite))
    const item = state.spriteResources.addCostume(sprite)
    expect.assert(item.gen instanceof CostumeGen)
    await item.gen.generate()

    let resumeTask!: () => void
    api.registerTaskHandler(aigc.TaskType.GenerateCostume, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (resumeTask = resolve))
      yield* defaultHandler()
    })

    const running = item.gen.generate().catch((err) => err)
    await api.waitForTaskCount(2)
    await history.undo()
    expect(state.spriteResources.gens).toHaveLength(0)
    expect(state.spriteResources.export()).toEqual({})

    resumeTask()
    expect(await running).toBeInstanceOf(Cancelled)
    expect([...api.tasks.values()].at(-1)?.task.status).toBe(aigc.TaskStatus.Cancelled)

    await history.redo()
    const [restored] = state.spriteResources.gens
    expect(restored.id).toBe(item.id)
    expect(restored.versions).toHaveLength(1)
  })

  it('guards pending names against collisions across rename, finish, and undo', async () => {
    const { state, sprite, history } = await setup()
    const first = state.spriteResources.addCostume(sprite)
    const second = state.spriteResources.addCostume(sprite)
    expect(() => second.gen.setName(first.gen.name)).toThrow()

    first.gen.setName('Scarf')
    expect.assert(first.gen instanceof CostumeGen)
    await first.gen.generate()
    const finished = await state.spriteResources.finish(first, history)
    expect.assert(finished instanceof Costume)
    await history.doAction({ name: { en: 'Rename', zh: '重命名' } }, () => finished.setName('Hat'))

    // Another generation claims 'Scarf' while first is finished; undoing deduplicates names.
    second.gen.setName('Scarf')
    await history.undo()
    await history.undo()
    const names = state.spriteResources.gens.map((g) => g.gen.name)
    expect(new Set(names).size).toBe(names.length)

    // An ordinary costume claims 'Cape' before finishing; finish auto-renames.
    const third = state.spriteResources.addCostume(sprite)
    third.gen.setName('Cape')
    expect.assert(third.gen instanceof CostumeGen)
    await third.gen.generate()
    sprite.addCostume(new Costume('Cape', files.fromText('cape.png', 'img')))
    const renamedOnFinish = await state.spriteResources.finish(third, history)
    expect(renamedOnFinish.name).not.toBe('Cape')
  })

  it('handles suggestion failures, removed sprites, and disposed editors gracefully', async () => {
    const { project, state, sprite, history } = await setup()
    const report = vi.spyOn(exception, 'capture')

    // Network failure reports via capture without affecting the sprite.
    api.injectErrorOnce('generateSpriteContentSettings', new Error('Unavailable'))
    await state.spriteResources.suggest(sprite)
    expect(state.spriteResources.gens).toHaveLength(0)
    expect(report).toHaveBeenCalledOnce()

    // Sprite removed mid-request drops recommendations silently.
    report.mockClear()
    vi.mocked(aigc.generateSpriteContentSettings).mockImplementationOnce(async (settings, lang) => {
      await history.doAction({ name: { en: 'Remove', zh: '删除' } }, () => project.removeSprite(sprite.id))
      return api.generateSpriteContentSettings(settings, lang)
    })
    await state.spriteResources.suggest(sprite)
    await history.undo()
    expect(state.spriteResources.gens).toHaveLength(0)
    expect(report).not.toHaveBeenCalled()

    // Disposing mid-request suppresses both results and errors.
    const succeeding = state.spriteResources.suggest(sprite)
    api.injectErrorOnce('generateSpriteContentSettings', new Error('Closed'))
    const failing = state.spriteResources.suggest(sprite)
    state.spriteResources.dispose()
    await Promise.all([succeeding, failing])
    expect(report).not.toHaveBeenCalled()
  })

  it('skips corrupted generations on load without blocking sibling generations', async () => {
    const { state, sprite } = await setup()
    const report = vi.spyOn(exception, 'capture')

    await state.spriteResources.load({ 'gen/sprite-resources/index.json': files.fromText('index.json', '{not-json') })
    expect(state.spriteResources.gens).toHaveLength(0)
    expect(report).toHaveBeenCalledOnce()

    report.mockClear()
    const valid = state.spriteResources.addCostume(sprite)
    const exported = state.spriteResources.export()
    const validConfigs = (await files.toConfig(exported['gen/sprite-resources/index.json']!)) as unknown[]
    exported['gen/sprite-resources/index.json'] = files.fromConfig('index.json', [
      { id: 'broken', spriteId: sprite.id, current: { type: 'costume', config: {} }, versions: [], index: -1 },
      ...validConfigs
    ])
    await state.spriteResources.load(exported)
    expect(state.spriteResources.gens.map((g) => g.id)).toEqual([valid.id])
    expect(report).toHaveBeenCalledOnce()
  })

  it('loads a legacy unfinished SpriteGen back into the two-phase flow', async () => {
    const { project, state } = await setup({ addToProject: false })
    const gen = new SpriteGen(i18n, project, { settings: { name: 'Fox', description: 'A fox' } })
    onTestFinished(() => gen.dispose())
    await gen.genImages()
    gen.setImageIndex(0)
    await gen.prepareContent()
    state.addSprite(gen)

    await state.load(state.export())
    expect(state.spriteResources.gens).toHaveLength(0)
    const [legacy] = state.sprites
    expect(legacy.isPreparePhase).toBe(false)
    await legacy.costumes[1].generate()
    await legacy.costumes[1].finish()
    const completed = await legacy.finish()
    expect(completed.costumes.map((c) => c.name)).toEqual(['default', 'costume-1'])
  })
})
