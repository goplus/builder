import { describe, expect, it } from 'vitest'

import { fromConfig, fromText, type Files } from '@/models/common/file'
import { mainCourseFilePath, PlaygroundCourseProject } from '@/models/playground-course/project'
import { History } from '@/components/editor/common/history'

const root = 'project'

function makeFiles(): Files {
  return {
    'index.json': fromConfig('index.json', {
      project: { type: 'spx', root },
      inEditorPath: '',
      copilotContext: ''
    }),
    [mainCourseFilePath]: fromText(mainCourseFilePath, 'onStart => {}'),
    'project/assets/index.json': fromConfig('index.json', {}),
    'assets/videos/step-to/index.json': fromConfig('index.json', { path: 'step-to.mp4', builder_id: 'video-id' }),
    'assets/videos/step-to/step-to.mp4': fromText('step-to.mp4', 'video')
  }
}

describe('Playground course history', () => {
  it('keeps the learner editor when undoing and redoing an embedded game edit', async () => {
    const project = new PlaygroundCourseProject()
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
