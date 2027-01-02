import { describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import * as video from '@/utils/video'
import { FS } from '@/models/common/fs'
import { makeSignedInMock } from '@/stores/user/test'

import { fromConfig, fromText, toConfig, toText, type Files } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { Sprite } from '@/models/game/sprite'
import Mutex from '@/utils/mutex'
import { CloudEditing } from '@/components/editor/common/editing'
import { mockCloudRecord } from '@/models/common/cloud/test'
import { mockFile } from '@/models/common/test'
import { History } from '@/components/editor/common/history'
import { LessonEditorState } from '../common/lesson/editor-state'
import { GameEditorState } from '../game/editor-state'
import { VideoDimensionsUpdater } from './video-dimensions-updater'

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
  it('exports only the embedded game after a shared edit without waiting for lesson video dimensions, then undoes the edit', async () => {
    const lesson = new PlaygroundLessonProject(new FS())
    await lesson.load({ metadata: lesson.export().metadata, files: makeFiles() })
    const game = lesson.project
    const cloudRecord = mockCloudRecord({ type: lesson.type })
    const editing = new CloudEditing(
      lesson,
      () => true,
      {
        confirmDiscardOtherBackup: async () => true,
        confirmDiscardStaleBackup: async () => true,
        openProject: () => {}
      },
      cloudRecord
    )
    const lessonEditor = new LessonEditorState(lesson, editing, cloudRecord, () => null)
    lessonEditor.disposeOnSignal(lesson.getSignal())
    editing.disposeOnSignal(lesson.getSignal())
    editing.init()
    const editor = new GameEditorState(game, editing, null, makeSignedInMock(null), () => true)
    editor.disposeOnSignal(lesson.getSignal())
    const cover = mockFile('exercise.png')
    editor.bindScreenshotTaker(async () => cover)
    expect(editor.cloudRecord).toBeNull()
    expect(lessonEditor.cloudRecord.isOwnedByCurrentUser).toBe(true)
    expect(editor.history).toBe(lessonEditor.history)
    const { history } = editor
    let resolve!: () => void
    const promise = new Promise<void>((done) => (resolve = done))
    const edit = history.doAction({ name: { en: 'Edit both', zh: '同时编辑' } }, async () => {
      lesson.setLessonCode('updated')
      await promise
      game.setDisplayName('Mini game')
      game.stage.setCode('println "new"')
    })
    let finishVideo!: () => void
    const read = vi.spyOn(video, 'readVideoDimensions').mockImplementation(
      () =>
        new Promise((resolve) => {
          finishVideo = () => resolve({ width: 640, height: 480 })
        })
    )
    const unregister = editing.registerUpdater(new VideoDimensionsUpdater(lesson, editing.mutex))
    const exported = editor.exportProject()
    resolve()
    await edit
    const exportedGame = await exported
    expect(game.thumbnail).toBe(cover)
    expect(lesson.videos[0].aspectRatio).toBeNull()
    finishVideo()
    await flushPromises()
    expect(exportedGame).toBe(game.export())
    expect(exportedGame.files[mainLessonFilePath]).toBeUndefined()
    const snapshot = await lessonEditor.exportProject()
    unregister()
    read.mockRestore()
    expect(lesson.videos[0].aspectRatio).toBe(4 / 3)
    expect(await toConfig(snapshot.files['assets/videos/step-to/index.json']!)).toMatchObject({
      width: 640,
      height: 480
    })
    expect(await toText(snapshot.files[mainLessonFilePath]!)).toBe('updated')
    expect(snapshot.metadata.type).toBe(lesson.type)
    expect(Object.values(snapshot.files)).toContain(cover)
    expect(snapshot).toBe(lesson.export())
    expect(snapshot.files).toBe(lesson.export().files)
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

  it('restores embedded game metadata from the lesson files on undo and redo', async () => {
    const lesson = new PlaygroundLessonProject(new FS())
    await lesson.load({ metadata: lesson.export().metadata, files: makeFiles() })
    const game = lesson.project
    game.addSprite(new Sprite(new FS(), 'Lita'))
    const initial = game.export()
    const history = new History(lesson)
    const thumbnail = fromText('cover.png', 'image')
    await history.doAction({ name: { en: 'Edit details', zh: '编辑作品信息' } }, () => {
      game.setDisplayName('Game')
      game.setThumbnail(thumbnail)
      game.setAIDescription('Summary', 'hash')
    })
    const edited = game.export()
    expect(edited.files).toBe(initial.files)
    expect(lesson.export().metadata.displayName).toBe('')
    await history.undo()
    expect(game.export().metadata).toEqual(initial.metadata)
    expect(game.sprites[0].name).toBe('Lita')
    await history.redo()
    expect(game.export().metadata).toEqual(edited.metadata)
    expect(game.thumbnail).toBe(thumbnail)
    expect(game.sprites[0].name).toBe('Lita')
    lesson.dispose()
  })

  it('exports the restored game when queued behind a lesson reload', async () => {
    const lesson = new PlaygroundLessonProject(new FS())
    const game = lesson.project
    const mutex = new Mutex()
    const history = new History(lesson, mutex)
    const files = makeFiles()
    files['project/main.spx'] = fromText('main.spx', 'println "updated"')
    const reload = history.doAction({ name: { en: 'Reload', zh: '重新加载' } }, () =>
      lesson.load({ metadata: lesson.export().metadata, files })
    )
    const queuedExport = mutex.runExclusive(() => game.export())
    await reload
    expect(await toText((await queuedExport).files['main.spx']!)).toBe('println "updated"')
    expect(lesson.project).toBe(game)
    lesson.dispose()
  })

  it('undoes and redoes alternating edits and a combined edit in order', async () => {
    const lesson = new PlaygroundLessonProject(new FS())
    await lesson.load({ metadata: lesson.export().metadata, files: makeFiles() })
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
    const project = new PlaygroundLessonProject(new FS())
    await project.load({ metadata: project.export().metadata, files: makeFiles() })
    const learnerProject = project.project
    const history = new History(project)
    await history.doAction({ name: { en: 'Edit game', zh: '编辑作品' } }, () => {
      learnerProject.stage.setCode('println "hello"')
    })
    await history.undo()
    expect(project.videos[0].name).toBe('step-to')
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(learnerProject.stage.code).not.toContain('hello')
    await history.redo()
    expect(project.videos[0].name).toBe('step-to')
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.stage.code).toBe('println "hello"')
    project.dispose()
  })
})
