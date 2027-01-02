import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, vi, it, onTestFinished } from 'vitest'
import { ref, type WatchSource } from 'vue'
import { Cancelled } from '@/utils/exception'
import * as aigc from '@/apis/aigc'
import * as projectApi from '@/apis/project'
import { FS } from '@/models/common/fs'
import { extractAIDescription } from '@/models/common'
import * as cloud from '@/models/common/cloud/file'
import * as files from '@/models/common/file'
import { hashFiles } from '@/models/common/hash'
import { mockFile } from '@/models/common/test'
import { Animation } from '@/models/game/animation'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { makeSignedInMock } from '@/stores/user/test'
import { deferred, mockCloudWrites, makeEditing, autoSaveToCloudDelay } from '../../common/test'
import { GameEditorState } from '.'

function setupGame(project: GameProject, isOnline: WatchSource<boolean> = () => true) {
  const { editing, cloudRecord, backupStore } = makeEditing({ project, isOnline })
  const editor = new GameEditorState(project, editing, cloudRecord, makeSignedInMock('owner'), isOnline)
  editor.disposeOnSignal(editing.getSignal())
  onTestFinished(() => project.dispose())
  return { editing, editor, backupStore }
}

describe('GameEditorState automatic updates', () => {
  let saveCloud: ReturnType<typeof mockCloudWrites>
  beforeEach(() => {
    vi.useFakeTimers()
    saveCloud = mockCloudWrites()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('cancels export if the editor or its shared session closes', async () => {
    const project = new PlaygroundLessonProject(new FS())
    onTestFinished(() => project.dispose())
    const { editing } = makeEditing({ project, cloudData: null })
    editing.init()
    const editor = new GameEditorState(project.project, editing, null, makeSignedInMock(null), () => true)
    editor.disposeOnSignal(editing.getSignal())
    const unlock = await editing.mutex.lock()
    const exporting = editor.exportProject()
    editor.dispose()
    unlock()
    await expect(exporting).rejects.toBeInstanceOf(Cancelled)
    const next = new GameEditorState(project.project, editing, null, makeSignedInMock(null), () => true)
    const pending = next.exportProject()
    editing.dispose()
    await expect(pending).rejects.toBeInstanceOf(Cancelled)
    next.dispose()
  })

  it('fills an embedded EffectFree game after reconnection without another edit or cloud write', async () => {
    const project = new PlaygroundLessonProject(new FS())
    onTestFinished(() => project.dispose())
    const game = project.project
    game.stage.setCode('var player ai.Player')
    const online = ref(false)
    const { editing } = makeEditing({ project, cloudData: null })
    const editor = new GameEditorState(game, editing, null, makeSignedInMock(null), online)
    editor.disposeOnSignal(editing.getSignal())
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('Ready')
    editing.init()
    await editing.flushEdits()
    await expect(editor.ensureAIDescription()).rejects.toThrow()
    expect(generate).not.toHaveBeenCalled()
    online.value = true
    await vi.advanceTimersByTimeAsync(1600)
    await vi.waitFor(() => expect(game.aiDescription).toBe('Ready'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(generate).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(true)
    expect(editing.history.getUndoAction()).toBeNull()
    expect(projectApi.updateProject).not.toHaveBeenCalled()
  })

  it('flushes a shared round in parallel without cancelling AI or the screenshot when dimensions arrive', async () => {
    const project = new GameProject(new FS())
    project.stage.setCode('var player ai.Player')
    project.stage.addBackdrop(new Backdrop(new FS(), 'forest', mockFile('forest.png')))
    const size = deferred<{ width: number; height: number }>()
    const ai = deferred<string>()
    const capture = deferred<files.File>()
    vi.spyOn(files, 'getImageSize').mockReturnValueOnce(size.promise)
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockReturnValue(ai.promise)
    const cover = mockFile('cover.png')
    const take = vi.fn(() => capture.promise)
    onTestFinished(() => project.dispose())
    const { editing } = makeEditing({ project, cloudData: null })
    const editor = new GameEditorState(project, editing, null, makeSignedInMock(null), () => true)
    editor.disposeOnSignal(editing.getSignal())
    editor.bindScreenshotTaker(take)
    editing.init()
    const exporting = editor.exportProject()
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
    expect(take).toHaveBeenCalledOnce()
    size.resolve({ width: 50, height: 80 })
    await flushPromises()
    expect(project.stage.backdrops[0].rawSize).toEqual({ width: 50, height: 80 })
    capture.resolve(cover)
    ai.resolve('Summary')
    const { metadata } = await exporting
    expect(metadata.thumbnail).toBe(cover)
    expect(metadata.aiDescription).toBe('Summary')
    expect(editor.history.getUndoAction()).toBeNull()
    await vi.advanceTimersByTimeAsync(2000)
    expect(take).toHaveBeenCalledOnce()
    expect(generate).toHaveBeenCalledOnce()
  })

  it('does not dirty a game when binding the viewer, and saves one automatic cover without a history step', async () => {
    const project = new GameProject(new FS())
    const original = mockFile('old.png')
    const updated = mockFile('new.png')
    project.setThumbnail(original)
    const { editing, editor } = setupGame(project)
    editing.init()

    const { history } = editing
    const take = vi.fn(async () => updated)
    const unbind = editor.bindScreenshotTaker(take)
    await vi.advanceTimersByTimeAsync(2500)
    expect(editing.dirty).toBe(false)
    expect(take).not.toHaveBeenCalled()
    expect(saveCloud).not.toHaveBeenCalled()
    unbind()
    editor.bindScreenshotTaker(take)
    await history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.stage.setCode('println "changed"'))
    await editor.editing.flushSaving()
    expect(project.thumbnail).toBe(updated)
    await vi.advanceTimersByTimeAsync(5000)
    expect(take).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(vi.mocked(cloud.saveFile).mock.lastCall?.[0]).toBe(updated)
    expect(saveCloud.mock.lastCall?.[2].thumbnail).toBe('https://example.com/cover.png')
    expect(editing.dirty).toBe(false)
    await history.undo()
    await vi.advanceTimersByTimeAsync(2000)
    expect(project.thumbnail).toBe(original)
    expect(history.getUndoAction()).toBeNull()
    expect(editing.dirty).toBe(false)
  })

  it('shares an in-flight capture for a missing cover and leaves the finished cover alone', async () => {
    const project = new GameProject(new FS())
    const { editing, editor } = setupGame(project)
    editing.init()

    const cover = mockFile('cover.png')
    const { promise: pending, resolve: finish } = deferred<void>()
    const take = vi.fn(async () => {
      await pending
      return cover
    })
    editor.bindScreenshotTaker(take)
    const first = editor.editing.flushEdits()
    const second = editor.editing.flushEdits()
    await vi.advanceTimersByTimeAsync(0)
    expect(take).toHaveBeenCalledOnce()
    finish()
    await Promise.all([first, second])
    expect(project.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(true)
    expect(saveCloud).not.toHaveBeenCalled()
    await editor.editing.flushSaving()
    expect(take).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledOnce()
  })

  it('saves edits without a viewer or when a missing cover cannot be generated', async () => {
    const project = new GameProject(new FS())
    const { editing, editor } = setupGame(project)
    editing.init()

    project.setDisplayName('Without viewer')
    await editor.editing.flushSaving()
    expect(saveCloud).toHaveBeenCalledOnce()
    const take = vi.fn().mockRejectedValue(new Error('No screenshot available'))
    editor.bindScreenshotTaker(take)
    project.setDisplayName('Unavailable cover')
    await editor.editing.flushSaving()
    expect(take).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(saveCloud.mock.lastCall?.[2]).toMatchObject({
      displayName: 'Unavailable cover',
      thumbnail: ''
    })
    expect(editing.dirty).toBe(false)
  })

  it('autosaves raw dimensions for backdrops, costumes and animation frames without a viewer or undo action', async () => {
    const project = new GameProject(new FS())
    const sprite = new Sprite(new FS(), 'Hero')
    sprite.addCostume(new Costume(new FS(), 'default', mockFile('default.png'), { bitmapResolution: 2 }))
    sprite.addAnimation(Animation.create('walk', [new Costume(new FS(), 'step', mockFile('step.png'))]))
    project.addSprite(sprite)
    project.stage.addBackdrop(new Backdrop(new FS(), 'forest', mockFile('forest.png')))
    const size = { width: 320, height: 240 }
    const measure = vi.spyOn(files, 'getImageSize').mockResolvedValue(size)
    const { editing, cloudRecord } = makeEditing({ project })
    onTestFinished(() => project.dispose())
    editing.init()
    const before = project.export()
    const editor = new GameEditorState(project, editing, cloudRecord, makeSignedInMock('owner'), () => true)
    editor.disposeOnSignal(editing.getSignal())
    await flushPromises()
    expect(measure).toHaveBeenCalledTimes(3)
    expect(editing.dirty).toBe(true)
    expect(project.export()).not.toBe(before)
    expect(editor.history.getUndoAction()).toBeNull()
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledOnce()
    const saved = vi.mocked(cloud.saveFiles).mock.lastCall![0]
    const dimensions = { imageWidth: 320, imageHeight: 240 }
    expect(await files.toConfig(saved['assets/index.json']!)).toMatchObject({ backdrops: [dimensions] })
    expect(await files.toConfig(saved['assets/sprites/Hero/index.json']!)).toMatchObject({
      costumes: [dimensions, dimensions]
    })
    expect(editing.dirty).toBe(false)
  })

  it('allows AI and image measurement to finish independently and checks the latest hash on publication', async () => {
    const project = new GameProject(new FS())
    project.stage.setCode('var player ai.Player')
    project.setAIDescription('Old', 'old-hash')
    project.stage.addBackdrop(new Backdrop(new FS(), 'forest', mockFile('forest.png')))
    const size = deferred<{ width: number; height: number }>()
    vi.spyOn(files, 'getImageSize').mockReturnValueOnce(size.promise)
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('Updated')
    const { editing, editor } = setupGame(project)

    editing.init()
    await editor.ensureAIDescription(true)
    expect(generate).toHaveBeenCalledOnce()
    size.resolve({ width: 320, height: 240 })
    await editing.flushEdits()
    expect(generate).toHaveBeenCalledOnce()
    await editor.ensureAIDescription(true)
    expect(generate).toHaveBeenCalledTimes(2)
    expect(generate.mock.calls[1][0]).toContain('imageWidth')
    expect(project.aiDescriptionHash).toBe(await hashFiles(project.exportGame().files))
  })

  it('waits for a pending screenshot despite failed AI and image reads, and still saves and exports', async () => {
    const project = new GameProject(new FS())
    project.stage.setCode('var player ai.Player')
    project.stage.addBackdrop(new Backdrop(new FS(), 'forest', mockFile('forest.png')))
    vi.spyOn(files, 'getImageSize').mockRejectedValue(new Error('Image unavailable'))
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockRejectedValue(new Error('AI unavailable'))
    const { editing, editor } = setupGame(project)
    editing.init()

    const { promise, resolve: finish } = deferred<files.File>()
    editor.bindScreenshotTaker(() => promise)
    const saving = editor.editing.flushSaving()
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
    expect(saveCloud).not.toHaveBeenCalled()
    const cover = mockFile('cover.png')
    finish(cover)
    await saving
    expect(saveCloud).toHaveBeenCalledOnce()
    expect((await editor.exportProject()).metadata.thumbnail).toBe(cover)
    expect(editor.history.getUndoAction()).toBeNull()
  })

  it('autosaves without waiting for AI, then waits for it before leaving and exporting', async () => {
    const project = new GameProject(new FS())
    const { promise, resolve: complete } = deferred<string>()
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockReturnValue(promise)
    const { editing, editor } = setupGame(project)

    editing.init()
    await editing.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () =>
      project.stage.setCode('var player ai.Player')
    )
    await vi.advanceTimersByTimeAsync(1100)
    expect(generate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
    const left = vi.fn()
    const leaving = editor.editing.flushSaving().then(left)
    expect(saveCloud).toHaveBeenCalledOnce()
    expect((await extractAIDescription({ ...vi.mocked(cloud.saveFiles).mock.lastCall![0] })).aiDescription).toBe('')
    expect(editing.dirty).toBe(false)
    const exported = editor.exportProject()
    await flushPromises()
    expect(left).not.toHaveBeenCalled()
    complete('Summary')
    expect((await exported).metadata.aiDescription).toBe('Summary')
    await leaving
    expect(editing.dirty).toBe(false)
    expect(editor.history.getUndoAction()?.name.en).toBe('Edit')
    await vi.advanceTimersByTimeAsync(1600)
    expect(await extractAIDescription({ ...vi.mocked(cloud.saveFiles).mock.lastCall![0] })).toMatchObject({
      aiDescription: 'Summary',
      aiDescriptionHash: expect.any(String)
    })
    project.stage.setCode('var player ai.Player\nprintln "edit"')
    await vi.advanceTimersByTimeAsync(5000)
    expect(generate).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledTimes(3)
    expect(editing.dirty).toBe(false)
  })

  it('fills a missing AI description in an untouched game even with a revision conflict', async () => {
    const project = new GameProject(new FS())
    project.stage.setCode('var player ai.Player')
    onTestFinished(() => project.dispose())
    const { editing, cloudRecord } = makeEditing({ project })
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('Recovered')
    vi.spyOn(cloudRecord!, 'conflict', 'get').mockReturnValue(new Cancelled('conflict'))
    const editor = new GameEditorState(project, editing, cloudRecord, makeSignedInMock('owner'), () => true)
    editor.disposeOnSignal(editing.getSignal())
    editing.init()
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(1600)
    await vi.waitFor(() => expect(project.aiDescription).toBe('Recovered'))
    expect(generate).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(true)
    expect(projectApi.updateProject).not.toHaveBeenCalled()
  })

  it('can edit during AI generation and discards a stale result', async () => {
    const project = new GameProject(new FS())
    const { editing } = setupGame(project)

    const { promise, resolve: complete } = deferred<string>()
    const generate = vi
      .spyOn(aigc, 'generateProjectDescription')
      .mockReturnValueOnce(promise)
      .mockResolvedValue('Current')
    editing.init()
    await editing.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () =>
      project.stage.setCode('var player ai.Player')
    )
    await vi.advanceTimersByTimeAsync(1600)
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
    await editing.history.doAction({ name: { en: 'Rename', zh: '改名' } }, () => project.setDisplayName('Updated'))
    complete('Stale')
    await flushPromises()
    expect(project.aiDescription).toBe('')
    await vi.advanceTimersByTimeAsync(1600)
    await vi.waitFor(() => expect(project.aiDescription).toBe('Current'))
    expect(generate).toHaveBeenCalledTimes(2)
  })

  it('backs up offline without AI and ignores a generation that outlives the editor', async () => {
    const project = new GameProject(new FS())
    const online = ref(false)
    const { editing, editor, backupStore } = setupGame(project, online)

    const { promise, resolve: finish } = deferred<string>()
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockReturnValueOnce(promise)
    editing.init()
    await editing.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () =>
      project.stage.setCode('var player ai.Player')
    )
    await vi.advanceTimersByTimeAsync(3000)
    expect(backupStore.save).toHaveBeenCalledOnce()
    expect(generate).not.toHaveBeenCalled()
    online.value = true
    await vi.advanceTimersByTimeAsync(1600)
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
    const leaving = editor.editing.flushSaving()
    await flushPromises()
    editing.dispose()
    await expect(leaving).rejects.toBeInstanceOf(Cancelled)
    finish('Too late')
    await flushPromises()
    expect(project.aiDescription).toBe('')
    expect(project.aiDescriptionHash).toBe('')
  })

  it('autosaves while the editor waits for a screenshot, then saves the cover', async () => {
    const project = new GameProject(new FS())
    const { editing, editor } = setupGame(project)
    editing.init()

    const cover = mockFile('cover.png')
    const { promise: pending, resolve: finish } = deferred<void>()
    const capture = vi.fn(async () => {
      await pending
      return cover
    })
    editor.bindScreenshotTaker(capture)
    project.stage.setCode('println "edit"')
    const saving = editor.editing.flushSaving()
    await vi.advanceTimersByTimeAsync(0)
    expect(capture).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1500)
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(saveCloud.mock.calls[0][2].thumbnail).toBe('')
    expect(editing.dirty).toBe(false)
    finish()
    await saving
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(vi.mocked(cloud.saveFile).mock.lastCall?.[0]).toBe(cover)
    expect(saveCloud.mock.calls[1][2].thumbnail).toBe('https://example.com/cover.png')
    expect(editing.dirty).toBe(false)
  })
})
