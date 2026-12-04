import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest'
import { setupAigcMock } from '@/models/spx/gen/aigc-mock'
import * as exception from '@/utils/exception'
import { Cancelled, DefaultException } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import * as aigc from '@/apis/aigc'
import * as files from '@/models/common/file'
import { makeSpxProject } from '@/models/spx/common/test'
import { Costume } from '@/models/spx/costume'
import { SpriteGen } from '@/models/spx/gen/sprite-gen'
import { AnimationGen } from '@/models/spx/gen/animation-gen'
import { CostumeGen } from '@/models/spx/gen/costume-gen'
import { mockSaveFile } from '@/models/spx/gen/test-helpers'
import { State } from '@/models/spx/sprite'
import { GenState } from './gen'
import { History } from './history'

const api = setupAigcMock()
const i18n = createI18n({ lang: 'en' })

beforeEach(() => {
  api.reset()
  mockSaveFile()
  vi.spyOn(files, 'getImageSize').mockResolvedValue({ width: 512, height: 512 })
})

async function setup() {
  const project = makeSpxProject()
  const state = new GenState(i18n, project)
  const gen = new SpriteGen(i18n, project, { settings: { name: 'Fox', description: 'A fox' } })
  onTestFinished(() => {
    state.dispose()
    project.dispose()
    gen.dispose()
  })
  await gen.genImages()
  gen.setImageIndex(0)
  return { project, state, gen }
}

describe('sprite generation in the editor', () => {
  it('adds the chosen costume and keeps recommended resources out of the game until adoption', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    await state.spriteResources.suggest(sprite)
    expect(sprite.costumes).toHaveLength(1)
    expect(sprite.animations).toHaveLength(0)
    expect(state.sprites).toHaveLength(0)
    expect(state.spriteResources.drafts.map((d) => d.gen.name)).toEqual(['costume-1', 'costume-2', 'walk', 'jump'])
    expect(
      state.spriteResources.drafts.every((d) => d.suggested && d.gen.referenceCostume === sprite.defaultCostume)
    ).toBe(true)

    const draft = state.spriteResources.drafts[2]
    const animation = draft.gen
    expect.assert(animation instanceof AnimationGen)
    await animation.generateVideo()
    animation.setFramesConfig({ startTime: 100, duration: 600, interval: 100 })
    animation.setFramesConfig({ startTime: 200, duration: 400, interval: 100 })
    expect(draft.versions).toHaveLength(1)
    sprite.defaultCostume!.setPivot({ x: 120, y: 170 })
    const adopted = await state.spriteResources.adopt(draft, new History(project))
    expect(sprite.animations[0]).toBe(adopted)
    expect(sprite.animations[0].duration).toBe(0.4)
    expect(sprite.animations[0].costumes[0].pivot).toEqual({ x: 120, y: 170 })
    expect(sprite.getAnimationBoundStates(adopted.id)).toEqual([State.Default])
    expect(state.spriteResources.drafts).not.toContain(draft)
  })

  it('restores versions with the project and keeps later results when generating from an earlier version', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const original = state.spriteResources.addCostume(sprite)
    expect.assert(original.gen instanceof CostumeGen)
    original.gen.setSettings({ description: 'Red scarf' })
    await original.gen.generate()
    original.gen.setSettings({ description: 'Green scarf' })
    await original.gen.generate()
    expect(original.index).toBe(1)
    const gameFiles = project.exportFiles()
    expect(Object.keys(gameFiles).some((path) => path.startsWith('gen/'))).toBe(false)
    const stored = state.export()
    await project.loadFiles(gameFiles)
    await state.load(stored)
    const draft = state.spriteResources.drafts[0]
    expect(draft.id).toBe(original.id)
    expect(draft.gen.sprite).toBe(project.sprites.find((s) => s.id === sprite.id))
    expect(draft.index).toBe(1)
    draft.select(0)
    expect(draft.gen.settings.description).toBe('Red scarf')
    draft.select(-1)
    expect(draft.hasMedia).toBe(false)
    expect(draft.gen.settings.description).toBe('Red scarf')
    expect(draft.versions).toHaveLength(2)
    draft.select(0)
    draft.select(10)
    expect(draft.index).toBe(0)
    draft.select(1)
    expect(draft.gen.settings.description).toBe('Green scarf')
    draft.select(0)
    const first = draft.gen
    expect.assert(first instanceof CostumeGen)
    api.injectErrorOnce('subscribeTaskEvents', new Error('Disconnected'))
    await expect(first.generate()).rejects.toThrow('Disconnected')
    expect(draft.versions).toHaveLength(2)
    expect(draft.hasMedia).toBe(false)
    draft.previousVersion()
    expect(draft.index).toBe(0)
    expect(draft.hasMedia).toBe(true)
    draft.previousVersion()
    expect(draft.index).toBe(-1)
    draft.nextVersion()
    expect.assert(draft.gen instanceof CostumeGen)
    draft.gen.setSettings({ description: 'Blue scarf' })
    await draft.gen.generate()
    expect(draft.index).toBe(2)
    expect(draft.versions).toHaveLength(3)
    draft.select(1)
    expect(draft.gen.settings.description).toBe('Green scarf')
    draft.select(2)
    expect(draft.gen.settings.description).toBe('Blue scarf')
    draft.discard()
    expect(draft.hasMedia).toBe(false)
    expect(draft.versions).toHaveLength(0)
    expect(draft.gen.sprite.costumes).toHaveLength(1)
  })

  it('keeps the selected trim for each video when switching versions and reopening the project', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addAnimation(sprite)
    expect.assert(draft.gen instanceof AnimationGen)
    draft.gen.setSettings({ description: 'Jump' })
    await draft.gen.generateVideo()
    const firstRange = { startTime: 200, duration: 630, interval: 90 }
    draft.gen.setFramesConfig(firstRange)
    await draft.gen.generateVideo()
    draft.gen.setFramesConfig({ startTime: 0, duration: 1200, interval: 100 })
    draft.select(0)
    expect(draft.gen.framesConfig).toEqual(firstRange)
    const saved = state.export()
    await state.load(saved)
    const reloaded = state.spriteResources.drafts[0]
    expect.assert(reloaded.gen instanceof AnimationGen)
    expect(reloaded.gen.framesConfig).toEqual(firstRange)
    reloaded.select(1)
    expect(reloaded.gen.framesConfig?.duration).toBe(1200)
    expect(reloaded.versions).toHaveLength(2)
  })

  it('applies the costume to the current sprite after an unrelated undo during adoption', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    const history = new History(project)
    const x = sprite.x
    await history.doAction({ name: { en: 'Move sprite', zh: '移动精灵' } }, () => sprite.setX(x + 20))
    vi.mocked(files.getImageSize).mockImplementationOnce(async () => {
      await history.undo()
      return { width: 512, height: 512 }
    })
    const costume = await state.spriteResources.adopt(draft, history)
    const current = project.sprites.find((s) => s.id === sprite.id)!
    expect(current).not.toBe(sprite)
    expect(current.x).toBe(x)
    expect(current.defaultCostume).toBe(costume)
    expect(sprite.costumes).toHaveLength(1)
    expect(state.spriteResources.drafts).not.toContain(draft)
    await history.undo()
    expect(state.spriteResources.drafts.find((d) => d.id === draft.id)?.versions).toHaveLength(1)
  })

  it.each([false, true])('handles undo during reference measurement (image replaced: %s)', async (replaceImage) => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const reference = sprite.defaultCostume!
    const originalImage = reference.img
    reference.setBitmapResolution(4)
    reference.setPivot({ x: 80, y: 90 })
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    const costume = await draft.gen.finish()
    const center = costume.pivot
    const history = new History(project)
    await history.doAction({ name: { en: 'Change reference', zh: '修改参考造型' } }, () => {
      reference.setPivot({ x: 0, y: 0 })
      reference.setBitmapResolution(1)
      if (replaceImage) reference.setImg(costume.img)
    })
    const measure = vi.mocked(files.getImageSize).mockClear()
    measure.mockImplementationOnce(async (image) => {
      expect(image).toBe(reference.img)
      await history.undo()
      return image === originalImage ? { width: 512, height: 512 } : { width: 120, height: 200 }
    })

    const adopting = state.spriteResources.adopt(draft, history)
    if (replaceImage) {
      await expect(adopting).rejects.toBeInstanceOf(DefaultException)
      expect(project.sprites.find((s) => s.id === sprite.id)!.costumes).toHaveLength(1)
      expect(history.getUndoAction()).toBeNull()
      expect(draft.gen.result ?? null).toBeNull()
    }
    const adopted = replaceImage ? await state.spriteResources.adopt(draft, history) : await adopting
    expect.assert(adopted instanceof Costume)
    const restoredSprite = project.sprites.find((s) => s.id === sprite.id)!
    expect(restoredSprite.defaultCostume).toBe(adopted)
    expect(adopted.pivot).toEqual({ x: center.x + 16, y: center.y + 26 })
    await history.undo()
    expect(history.getUndoAction()).toBeNull()
  })

  it('does not adopt a removed draft when its pending operation finishes', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    const history = new History(project)
    const pending = state.spriteResources.adopt(draft, history)
    state.spriteResources.remove(draft)
    await expect(pending).rejects.toBeInstanceOf(Cancelled)
    expect(sprite.costumes).toHaveLength(1)
    expect(history.getUndoAction()).toBeNull()
  })

  it('asks for another adoption when the trim changes during extraction and uses the new range on retry', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addAnimation(sprite)
    const animation = draft.gen
    expect.assert(animation instanceof AnimationGen)
    await animation.generateVideo()
    animation.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    const history = new History(project)
    const applying = state.spriteResources.adopt(draft, history)
    animation.setFramesConfig({ startTime: 200, duration: 600, interval: 100 })
    await expect(applying).rejects.toBeInstanceOf(DefaultException)
    expect(history.getUndoAction()).toBeNull()
    const retry = state.spriteResources.adopt(draft, history)
    animation.setFramesConfig({ startTime: 200, duration: 600, interval: 100 })
    await retry
    expect(sprite.animations[0].duration).toBe(0.6)
    expect(draft.versions).toHaveLength(1)
  })

  it('loads a legacy unfinished sprite back into the original generation flow', async () => {
    const { state, gen } = await setup()
    await gen.prepareContent()
    state.addSprite(gen)
    await state.load(state.export())
    expect(state.spriteResources.drafts).toHaveLength(0)
    const [legacy] = state.sprites
    expect(legacy.isPreparePhase).toBe(false)
    expect(legacy.animations).toHaveLength(2)
    expect(legacy.costumes).toHaveLength(3)
    await legacy.costumes[1].generate()
    await legacy.costumes[1].finish()
    const completed = await legacy.finish()
    expect(completed.costumes.map((c) => c.name)).toEqual(['default', 'costume-1'])
  })

  it('restores pending generation history when sprite deletion is undone', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    await draft.gen.generate()
    expect(draft.versions).toHaveLength(2)
    const history = new History(project)
    await history.doAction({ name: { en: 'Remove', zh: '删除' } }, () => project.removeSprite(sprite.id))
    await history.undo()
    expect(project.sprites.some((s) => s.id === sprite.id)).toBe(true)
    expect(state.spriteResources.drafts.find((d) => d.id === draft.id)?.versions).toHaveLength(2)
  })

  it('keeps drafts across undo and redo of an ordinary sprite import, and omits missing owners from saves', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    const history = new History(project)
    await history.doAction({ name: { en: 'Import sprite', zh: '导入精灵' } }, () => project.addSprite(sprite))
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    await draft.gen.generate()
    draft.select(0)
    await history.undo()
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(state.spriteResources.export()).toEqual({})
    await history.redo()
    const [restored] = state.spriteResources.drafts
    expect(restored.id).toBe(draft.id)
    expect(restored.gen.sprite).toBe(project.sprites.find((s) => s.id === sprite.id))
    expect(restored.versions).toHaveLength(2)
    expect(restored.index).toBe(0)
    await state.spriteResources.adopt(restored, history)
    expect(project.sprites.find((s) => s.id === sprite.id)?.costumes).toHaveLength(2)
  })

  it('checks sibling pending names when renaming', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const first = state.spriteResources.addCostume(sprite)
    const second = state.spriteResources.addCostume(sprite)
    expect(second.gen.name).not.toBe(first.gen.name)
    expect(() => second.gen.setName(first.gen.name)).toThrow()
    expect.assert(second.gen instanceof CostumeGen)
    await second.gen.generate()
    second.gen.setName('Cape')
    second.select(-1)
    second.select(0)
    expect(second.gen.name).toBe('Cape')
    const walk = state.spriteResources.addAnimation(sprite)
    const jump = state.spriteResources.addAnimation(sprite)
    expect(() => jump.gen.setName(walk.gen.name)).toThrow()
    await state.load(state.export())
    expect(() => state.spriteResources.drafts[0].gen.setName('Cape')).toThrow()
  })

  it('uses the pivot of the reference that produced the accepted version', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const originalReference = sprite.defaultCostume!
    const nextReference = originalReference.clone()
    sprite.addCostume(nextReference)
    originalReference.setPivot({ x: 160, y: 140 })
    nextReference.setPivot({ x: 30, y: 70 })
    const draft = state.spriteResources.addAnimation(sprite)
    const animation = draft.gen
    expect.assert(animation instanceof AnimationGen)
    animation.setReferenceCostume(originalReference.id)
    await animation.generateVideo()
    animation.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    animation.setReferenceCostume(nextReference.id)
    expect(draft.hasMedia).toBe(true)
    await state.spriteResources.adopt(draft, new History(project))
    expect(sprite.animations[0].costumes[0].pivot).toEqual(originalReference.pivot)
  })

  it('retains the chosen versions when undoing adoption', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const sibling = state.spriteResources.addAnimation(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    await draft.gen.generate()
    const history = new History(project)
    await state.spriteResources.adopt(draft, history)
    await history.undo()
    expect(project.sprites.find((s) => s.id === sprite.id)!.costumes).toHaveLength(1)
    const restored = state.spriteResources.drafts.find((v) => v.id === draft.id)!
    expect(restored.versions).toHaveLength(2)
    expect(restored.gen.finishState.status).toBe('initial')
    restored.select(0)
    sibling.gen.setSettings({ description: 'Jump forward' })
    await history.redo()
    expect(state.spriteResources.drafts).toEqual([sibling])
    await history.undo()
    expect(state.spriteResources.drafts.find((v) => v.id === draft.id)?.index).toBe(0)
    expect(sibling.gen.settings.description).toBe('Jump forward')
  })

  it('drops recommendations that arrive after the sprite is removed', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const history = new History(project)
    const report = vi.spyOn(exception, 'capture')
    vi.mocked(aigc.generateSpriteContentSettings).mockImplementationOnce(async (settings, lang) => {
      await history.doAction({ name: { en: 'Remove', zh: '删除' } }, () => project.removeSprite(sprite.id))
      return api.generateSpriteContentSettings(settings, lang)
    })
    await state.spriteResources.suggest(sprite)
    await history.undo()
    expect(project.sprites.some((s) => s.id === sprite.id)).toBe(true)
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(report).not.toHaveBeenCalled()
  })

  it('stops handling recommendations after the editor closes', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const report = vi.spyOn(exception, 'capture')
    const succeeding = state.spriteResources.suggest(sprite)
    api.injectErrorOnce('generateSpriteContentSettings', new Error('Network error'))
    const failing = state.spriteResources.suggest(sprite)
    state.spriteResources.dispose()
    await Promise.all([succeeding, failing])
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(report).not.toHaveBeenCalled()
  })

  it('adds a selected initial costume even when recommendations fail', async () => {
    const { gen, project, state } = await setup()
    api.injectErrorOnce('generateSpriteContentSettings', new Error('Recommendations unavailable'))
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    await state.spriteResources.suggest(sprite)
    expect(sprite.defaultCostume).not.toBeNull()
    expect(project.sprites).toContain(sprite)
    expect(state.spriteResources.drafts).toHaveLength(0)
  })

  it('reserves pending draft names on owner and avoids duplicate names when undoing adoption', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const first = state.spriteResources.addCostume(sprite)
    first.gen.setName('Cape')
    expect.assert(first.gen instanceof CostumeGen)
    await first.gen.generate()
    const history = new History(project)
    const adopted = await state.spriteResources.adopt(first, history)
    expect.assert(adopted instanceof Costume)
    await history.doAction({ name: { en: 'Rename', zh: '重命名' } }, () => adopted.setName('Hat'))

    const second = state.spriteResources.addCostume(sprite)
    second.gen.setName('Cape')
    const owner = state.spriteResources.owner(sprite)
    expect(owner.costumes.map((c) => c.name)).toContain('Cape')

    await history.undo()
    await history.undo()
    const names = state.spriteResources.drafts.map((d) => d.gen.name)
    expect(names).toHaveLength(2)
    expect(new Set(names).size).toBe(2)
  })

  it('skips corrupted drafts on load without blocking project loading or sibling drafts', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const report = vi.spyOn(exception, 'capture')

    // Invalid JSON in index.json
    await state.spriteResources.load({
      'gen/sprite-resources/index.json': files.fromText('index.json', '{not-json')
    })
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(report).toHaveBeenCalled()

    // Non-array index.json
    report.mockClear()
    await state.spriteResources.load({
      'gen/sprite-resources/index.json': files.fromConfig('index.json', { unexpected: true })
    })
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(report).toHaveBeenCalled()

    // One corrupt entry alongside one valid entry
    report.mockClear()
    const valid = state.spriteResources.addCostume(sprite)
    const exported = state.spriteResources.export()
    const validConfigs = (await files.toConfig(exported['gen/sprite-resources/index.json']!)) as unknown[]
    exported['gen/sprite-resources/index.json'] = files.fromConfig('index.json', [
      { id: 'broken', spriteId: sprite.id, current: { type: 'costume', config: {} }, versions: [], index: -1 },
      ...validConfigs
    ])
    await state.spriteResources.load(exported)
    expect(state.spriteResources.drafts.map((d) => d.id)).toEqual([valid.id])
    expect(report).toHaveBeenCalledTimes(1)
  })

  it('cancels in-flight generation tasks when their sprite is removed while keeping completed versions for undo', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    expect(draft.versions).toHaveLength(1)

    let resumeTask!: () => void
    const paused = new Promise<void>((resolve) => {
      resumeTask = resolve
    })
    api.registerTaskHandler(aigc.TaskType.GenerateCostume, async function* (_task, _params, defaultHandler) {
      await paused
      yield* defaultHandler()
    })

    const running = draft.gen.generate().catch((err) => err)
    await api.waitForTaskCount(2)
    const history = new History(project)
    await history.doAction({ name: { en: 'Remove', zh: '删除' } }, () => project.removeSprite(sprite.id))
    resumeTask()
    expect(await running).toBeInstanceOf(Cancelled)
    expect([...api.tasks.values()].at(-1)?.task.status).toBe(aigc.TaskStatus.Cancelled)

    await history.undo()
    expect(state.spriteResources.drafts.find((d) => d.id === draft.id)?.versions).toHaveLength(1)
  })

  it('resolves name collisions automatically when adopting a draft whose name was taken by an ordinary resource', async () => {
    const { project, state, gen } = await setup()
    const sprite = await gen.finishWithDefaultCostume()
    project.addSprite(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    draft.gen.setName('Cape')
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    // An ordinary costume takes the same name before adoption.
    sprite.addCostume(new Costume('Cape', files.fromText('cape.png', 'img')))

    const adopted = await state.spriteResources.adopt(draft, new History(project))
    expect(adopted.name).not.toBe('Cape')
    expect(sprite.costumes.map((c) => c.name)).toContain('Cape')
    expect(sprite.costumes.map((c) => c.name)).toContain(adopted.name)
  })
})
