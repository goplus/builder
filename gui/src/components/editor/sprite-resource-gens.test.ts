import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest'
import { setupAigcMock } from '@/models/spx/gen/aigc-mock'
import * as exception from '@/utils/exception'
import { Cancelled, DefaultException } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import * as aigc from '@/apis/aigc'
import * as files from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { makeSpxProject } from '@/models/spx/common/test'
import { Costume } from '@/models/spx/costume'
import { SpriteGen } from '@/models/spx/gen/sprite-gen'
import { AnimationGen } from '@/models/spx/gen/animation-gen'
import { CostumeGen } from '@/models/spx/gen/costume-gen'
import { mockSaveFile } from '@/models/spx/gen/test-helpers'
import { Sprite, State } from '@/models/spx/sprite'
import { GenState } from './gen'
import { History } from './history'

const api = setupAigcMock()
const i18n = createI18n({ lang: 'en' })

beforeEach(() => {
  api.reset()
  mockSaveFile()
  vi.spyOn(files, 'getImageSize').mockResolvedValue({ width: 512, height: 512 })
})

async function setup({ addToProject = true } = {}) {
  const project = makeSpxProject()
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
  it('keeps suggested resources out of the project until adopted with aligned pivot and bound states', async () => {
    const { sprite, state, history } = await setup()
    await state.spriteResources.suggest(sprite)
    expect(sprite.costumes).toHaveLength(1)
    expect(sprite.animations).toHaveLength(0)
    expect(state.spriteResources.drafts.map((d) => d.gen.name)).toEqual(['costume-1', 'costume-2', 'walk', 'jump'])
    expect(
      state.spriteResources.drafts.every((d) => d.suggested && d.gen.referenceCostume === sprite.defaultCostume)
    ).toBe(true)

    const draft = state.spriteResources.drafts[2]
    const animation = draft.gen
    expect.assert(animation instanceof AnimationGen)
    await animation.generateVideo()
    animation.setFramesConfig({ startTime: 200, duration: 400, interval: 100 })
    sprite.defaultCostume!.setPivot({ x: 120, y: 170 })

    const adopted = await state.spriteResources.adopt(draft, history)
    expect(sprite.animations[0]).toBe(adopted)
    expect(sprite.animations[0].duration).toBe(0.4)
    expect(sprite.animations[0].costumes[0].pivot).toEqual({ x: 120, y: 170 })
    expect(sprite.getAnimationBoundStates(adopted.id)).toEqual([State.Default])
    expect(state.spriteResources.drafts).not.toContain(draft)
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

    const draft = state.spriteResources.drafts[0]
    expect(draft.id).toBe(original.id)
    expect(draft.gen.sprite).toBe(project.sprites.find((s) => s.id === sprite.id))
    expect(draft.index).toBe(1)

    draft.select(0)
    expect(draft.gen.settings.description).toBe('Red scarf')
    draft.select(-1)
    expect(draft.hasMedia).toBe(false)
    draft.select(10)
    expect(draft.index).toBe(-1)
    draft.nextVersion()
    expect(draft.index).toBe(0)

    expect.assert(draft.gen instanceof CostumeGen)
    api.injectErrorOnce('subscribeTaskEvents', new Error('Disconnected'))
    await expect(draft.gen.generate()).rejects.toThrow('Disconnected')
    expect(draft.hasMedia).toBe(false)
    // previousVersion restores the selected version after a failed retry before stepping further back.
    draft.previousVersion()
    expect(draft.index).toBe(0)
    expect(draft.hasMedia).toBe(true)

    draft.gen.setSettings({ description: 'Blue scarf' })
    await draft.gen.generate()
    expect(draft.versions).toHaveLength(3)
    expect(draft.index).toBe(2)

    draft.discard()
    expect(draft.hasMedia).toBe(false)
    expect(draft.versions).toHaveLength(0)
  })

  it('applies the costume to the current sprite instance after an unrelated undo during adoption', async () => {
    const { project, state, sprite, history } = await setup()
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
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
    await history.undo()
    expect(state.spriteResources.drafts.find((d) => d.id === draft.id)?.versions).toHaveLength(1)
  })

  it.each([false, true])('handles undo during reference measurement (image replaced: %s)', async (replaceImage) => {
    const { project, state, sprite, history } = await setup()
    const reference = sprite.defaultCostume!
    const originalImage = reference.img
    reference.setBitmapResolution(4)
    reference.setPivot({ x: 80, y: 90 })
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    const costume = await draft.gen.finish()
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

    const adopting = state.spriteResources.adopt(draft, history)
    if (replaceImage) {
      await expect(adopting).rejects.toBeInstanceOf(DefaultException)
      expect(history.getUndoAction()).toBeNull()
      expect(draft.gen.result ?? null).toBeNull()
    }
    const adopted = replaceImage ? await state.spriteResources.adopt(draft, history) : await adopting
    expect.assert(adopted instanceof Costume)
    expect(project.sprites.find((s) => s.id === sprite.id)!.defaultCostume).toBe(adopted)
    expect(adopted.pivot).toEqual({ x: center.x + 16, y: center.y + 26 })
  })

  it('rejects adopting a removed draft or a stale trim, and uses the updated trim on retry', async () => {
    const { state, sprite, history } = await setup()
    const removed = state.spriteResources.addCostume(sprite)
    expect.assert(removed.gen instanceof CostumeGen)
    await removed.gen.generate()
    const pendingRemove = state.spriteResources.adopt(removed, history)
    state.spriteResources.remove(removed)
    await expect(pendingRemove).rejects.toBeInstanceOf(Cancelled)

    const draft = state.spriteResources.addAnimation(sprite)
    expect.assert(draft.gen instanceof AnimationGen)
    await draft.gen.generateVideo()
    draft.gen.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    const applying = state.spriteResources.adopt(draft, history)
    draft.gen.setFramesConfig({ startTime: 200, duration: 600, interval: 100 })
    await expect(applying).rejects.toBeInstanceOf(DefaultException)
    expect(history.getUndoAction()).toBeNull()

    await state.spriteResources.adopt(draft, history)
    expect(sprite.animations[0].duration).toBe(0.6)
  })

  it('uses the pivot of the reference recorded on the accepted version', async () => {
    const { state, sprite, history } = await setup()
    const originalReference = sprite.defaultCostume!
    const nextReference = originalReference.clone()
    sprite.addCostume(nextReference)
    originalReference.setPivot({ x: 160, y: 140 })
    nextReference.setPivot({ x: 30, y: 70 })

    const draft = state.spriteResources.addAnimation(sprite)
    expect.assert(draft.gen instanceof AnimationGen)
    draft.gen.setReferenceCostume(originalReference.id)
    await draft.gen.generateVideo()
    draft.gen.setFramesConfig({ startTime: 0, duration: 400, interval: 100 })
    draft.gen.setReferenceCostume(nextReference.id)

    await state.spriteResources.adopt(draft, history)
    expect(sprite.animations[0].costumes[0].pivot).toEqual(originalReference.pivot)
  })

  it('retains versions and sibling edits across adopt undo and redo', async () => {
    const { project, state, sprite, history } = await setup()
    const sibling = state.spriteResources.addAnimation(sprite)
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()
    await draft.gen.generate()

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

  it('hides and omits drafts while their sprite is undone, cancels in-flight tasks, and restores on redo/undo', async () => {
    const { project, state, sprite, history } = await setup({ addToProject: false })
    await history.doAction({ name: { en: 'Import sprite', zh: '导入精灵' } }, () => project.addSprite(sprite))
    const draft = state.spriteResources.addCostume(sprite)
    expect.assert(draft.gen instanceof CostumeGen)
    await draft.gen.generate()

    let resumeTask!: () => void
    api.registerTaskHandler(aigc.TaskType.GenerateCostume, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (resumeTask = resolve))
      yield* defaultHandler()
    })

    const running = draft.gen.generate().catch((err) => err)
    await api.waitForTaskCount(2)
    await history.undo()
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(state.spriteResources.export()).toEqual({})

    resumeTask()
    expect(await running).toBeInstanceOf(Cancelled)
    expect([...api.tasks.values()].at(-1)?.task.status).toBe(aigc.TaskStatus.Cancelled)

    await history.redo()
    const [restored] = state.spriteResources.drafts
    expect(restored.id).toBe(draft.id)
    expect(restored.versions).toHaveLength(1)
  })

  it('guards pending names against collisions across rename, adopt, and undo', async () => {
    const { state, sprite, history } = await setup()
    const first = state.spriteResources.addCostume(sprite)
    const second = state.spriteResources.addCostume(sprite)
    expect(() => second.gen.setName(first.gen.name)).toThrow()

    first.gen.setName('Scarf')
    expect.assert(first.gen instanceof CostumeGen)
    await first.gen.generate()
    const adopted = await state.spriteResources.adopt(first, history)
    expect.assert(adopted instanceof Costume)
    await history.doAction({ name: { en: 'Rename', zh: '重命名' } }, () => adopted.setName('Hat'))

    // Another draft claims 'Scarf' while first is adopted; undoing adoption deduplicates names.
    second.gen.setName('Scarf')
    await history.undo()
    await history.undo()
    const names = state.spriteResources.drafts.map((d) => d.gen.name)
    expect(new Set(names).size).toBe(names.length)

    // An ordinary costume claims 'Cape' before adoption; adopt auto-renames.
    const third = state.spriteResources.addCostume(sprite)
    third.gen.setName('Cape')
    expect.assert(third.gen instanceof CostumeGen)
    await third.gen.generate()
    sprite.addCostume(new Costume('Cape', files.fromText('cape.png', 'img')))
    const renamedOnAdopt = await state.spriteResources.adopt(third, history)
    expect(renamedOnAdopt.name).not.toBe('Cape')
  })

  it('handles suggestion failures, removed sprites, and disposed editors gracefully', async () => {
    const { project, state, sprite, history } = await setup()
    const report = vi.spyOn(exception, 'capture')

    // Network failure reports via capture without affecting the sprite.
    api.injectErrorOnce('generateSpriteContentSettings', new Error('Unavailable'))
    await state.spriteResources.suggest(sprite)
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(report).toHaveBeenCalledOnce()

    // Sprite removed mid-request drops recommendations silently.
    report.mockClear()
    vi.mocked(aigc.generateSpriteContentSettings).mockImplementationOnce(async (settings, lang) => {
      await history.doAction({ name: { en: 'Remove', zh: '删除' } }, () => project.removeSprite(sprite.id))
      return api.generateSpriteContentSettings(settings, lang)
    })
    await state.spriteResources.suggest(sprite)
    await history.undo()
    expect(state.spriteResources.drafts).toHaveLength(0)
    expect(report).not.toHaveBeenCalled()

    // Disposing mid-request suppresses both results and errors.
    const succeeding = state.spriteResources.suggest(sprite)
    api.injectErrorOnce('generateSpriteContentSettings', new Error('Closed'))
    const failing = state.spriteResources.suggest(sprite)
    state.spriteResources.dispose()
    await Promise.all([succeeding, failing])
    expect(report).not.toHaveBeenCalled()
  })

  it('skips corrupted drafts on load without blocking sibling drafts', async () => {
    const { state, sprite } = await setup()
    const report = vi.spyOn(exception, 'capture')

    await state.spriteResources.load({ 'gen/sprite-resources/index.json': files.fromText('index.json', '{not-json') })
    expect(state.spriteResources.drafts).toHaveLength(0)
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
    expect(state.spriteResources.drafts.map((d) => d.id)).toEqual([valid.id])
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
    expect(state.spriteResources.drafts).toHaveLength(0)
    const [legacy] = state.sprites
    expect(legacy.isPreparePhase).toBe(false)
    await legacy.costumes[1].generate()
    await legacy.costumes[1].finish()
    const completed = await legacy.finish()
    expect(completed.costumes.map((c) => c.name)).toEqual(['default', 'costume-1'])
  })
})
