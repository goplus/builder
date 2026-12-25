import { describe, expect, it } from 'vitest'

import { fromConfig, fromText, toConfig, toText, type Files } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { Sprite } from '@/models/game/sprite'
import Mutex from '@/utils/mutex'
import { CloudEditing } from '@/components/editor/common/editing'
import { createEditorFlush } from '@/components/editor/common/flush'
import { ThumbnailUpdater } from '@/components/editor/game/thumbnail-updater'
import { mockFile } from '@/models/common/test'
import { History } from '@/components/editor/common/history'

const root = 'project'

function makeFiles(): Files {
  return {
    'index.json': fromConfig('index.json', {
      project: { type: 'spx', root },
      inEditorPath: '',
      copilotContext: ''
    }),
    [mainLessonFilePath]: fromText(mainLessonFilePath, 'onStart => {}'),
    'project/assets/index.json': fromConfig('index.json', {}),
    'assets/videos/step-to/index.json': fromConfig('index.json', { path: 'step-to.mp4', builder_id: 'video-id' }),
    'assets/videos/step-to/step-to.mp4': fromText('step-to.mp4', 'video')
  }
}

describe('Playground lesson history', () => {
  it('waits for one lesson action when exporting only its game, and undoes the whole edit', async () => {
    const lesson = new PlaygroundLessonProject()
    await lesson.loadFiles(makeFiles())
    const game = lesson.project
    const editing = new CloudEditing(lesson, () => true, null, {
      confirmDiscardOtherBackup: async () => true,
      confirmDiscardStaleBackup: async () => true,
      openProject: () => {}
    })
    editing.disposeOnSignal(lesson.getSignal())
    const updater = new ThumbnailUpdater(game)
    updater.disposeOnSignal(lesson.getSignal())
    const cover = mockFile('exercise.png')
    updater.bindScreenshotTaker(async () => cover)
    const editor = createEditorFlush(editing, () => updater.flush(), game)
    const history = new History(lesson, editing.mutex)
    let resolve!: () => void
    const promise = new Promise<void>((done) => (resolve = done))
    const edit = history.doAction({ name: { en: 'Edit both', zh: '同时编辑' } }, async () => {
      lesson.setLessonCode('updated')
      await promise
      game.setDisplayName('Mini game')
      game.stage.setCode('println "new"')
    })
    const exported = editor.export()
    resolve()
    await edit
    const { metadata, files } = await exported
    expect(metadata.displayName).toBe('Mini game')
    expect(metadata.thumbnail).toBe(cover)
    expect(await toText(files['main.spx']!)).toBe('println "new"')
    expect(files[mainLessonFilePath]).toBeUndefined()
    const snapshot = lesson.export()
    expect(snapshot.files).toBe(lesson.exportFiles())
    expect(await toConfig(snapshot.files['project/builder-meta.json']!)).toMatchObject({ displayName: 'Mini game' })
    expect(await toText(snapshot.files['project/main.spx']!)).toBe('println "new"')
    await history.undo()
    expect(history.getUndoAction()).toBeNull()
    expect(lesson.lessonCode).toBe('onStart => {}')
    expect(game.displayName).toBe('')
    expect(game.stage.code).not.toContain('new')
    await history.redo()
    expect(lesson.lessonCode).toBe('updated')
    expect(game.displayName).toBe('Mini game')
    expect(game.stage.code).toBe('println "new"')
    lesson.dispose()
  })

  it('restores embedded metadata from the lesson files without replacing sprites or media', async () => {
    const lesson = new PlaygroundLessonProject()
    await lesson.loadFiles(makeFiles())
    const game = lesson.project
    game.addSprite(new Sprite('Lita'))
    const sprite = game.sprites[0]
    const video = lesson.videos[0]
    const initial = game.export()
    const history = new History(lesson)
    const thumbnail = fromText('cover.png', 'image')
    await history.doAction({ name: { en: 'Edit details', zh: '编辑作品信息' } }, () => {
      game.setMetadata({ displayName: 'Game', thumbnail, aiDescription: 'Summary', aiDescriptionHash: 'hash' })
    })
    const edited = game.export()
    expect(edited.files).toBe(initial.files)
    expect(lesson.export().metadata.displayName).toBe('')
    await history.undo()
    expect(game.export().metadata).toEqual(initial.metadata)
    expect(game.sprites[0]).toBe(sprite)
    expect(lesson.videos[0]).toBe(video)
    await history.redo()
    expect(game.export().metadata).toEqual(edited.metadata)
    expect(game.thumbnail).toBe(thumbnail)
    expect(game.sprites[0]).toBe(sprite)
    expect(lesson.videos[0]).toBe(video)
    lesson.dispose()
  })

  it('exports the restored game when queued behind a lesson reload', async () => {
    const lesson = new PlaygroundLessonProject()
    const game = lesson.project
    const mutex = new Mutex()
    const history = new History(lesson, mutex)
    const files = makeFiles()
    files['project/main.spx'] = fromText('main.spx', 'println "updated"')
    const reload = history.doAction({ name: { en: 'Reload', zh: '重新加载' } }, () => lesson.loadFiles(files))
    const queuedExport = mutex.runExclusive(() => game.export())
    await reload
    expect(await toText((await queuedExport).files['main.spx']!)).toBe('println "updated"')
    expect(lesson.project).toBe(game)
    lesson.dispose()
  })

  it('undoes and redoes alternating edits and a combined edit in order', async () => {
    const lesson = new PlaygroundLessonProject()
    await lesson.loadFiles(makeFiles())
    const history = new History(lesson)
    const values = () => [lesson.lessonCode, lesson.project.stage.code]
    const before = values()
    await history.doAction({ name: { en: 'Program', zh: '程序' } }, () => lesson.setLessonCode('first'))
    const first = values()
    await history.doAction({ name: { en: 'Game', zh: '作品' } }, () => lesson.project.stage.setCode('second'))
    const second = values()
    await history.doAction({ name: { en: 'Both', zh: '两者' } }, () => {
      lesson.setLessonCode('third')
      lesson.project.stage.setCode('third')
    })
    for (const expected of [second, first, before]) {
      await history.undo()
      expect(values()).toEqual(expected)
    }
    for (const expected of [first, second, ['third', 'third']]) {
      await history.redo()
      expect(values()).toEqual(expected)
    }
    lesson.dispose()
  })

  it('keeps the learner editor when undoing and redoing an embedded game edit', async () => {
    const project = new PlaygroundLessonProject()
    await project.loadFiles(makeFiles())
    const learnerProject = project.project
    const video = project.videos[0]
    const history = new History(project)
    await history.doAction({ name: { en: 'Edit game', zh: '编辑作品' } }, () => {
      learnerProject.stage.setCode('println "hello"')
    })
    await history.undo()
    expect(project.videos[0]).toBe(video)
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(learnerProject.stage.code).not.toContain('hello')
    await history.redo()
    expect(project.videos[0]).toBe(video)
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.stage.code).toBe('println "hello"')
    project.dispose()
  })
})
