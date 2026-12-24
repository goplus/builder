import { describe, expect, it } from 'vitest'

import { fromConfig, fromText, type Files } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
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
    const history = new History(project)
    await history.doAction({ name: { en: 'Edit game', zh: '编辑作品' } }, () => {
      learnerProject.stage.setCode('println "hello"')
    })
    await history.undo()
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(learnerProject.stage.code).not.toContain('hello')
    await history.redo()
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.stage.code).toBe('println "hello"')
    project.dispose()
  })
})
