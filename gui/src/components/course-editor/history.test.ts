import { describe, expect, it } from 'vitest'

import { fromConfig, fromText, type Files } from '@/models/common/file'
import { mainCourseFilePath, PlaygroundCourseProject } from '@/models/playground-course/project'
import { createCourseHistory } from './history'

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

describe('createCourseHistory', () => {
  it('keeps the learner editor and unchanged resource files when restoring only the course program', async () => {
    const project = new PlaygroundCourseProject()
    await project.loadFiles(makeFiles())
    const learnerProject = project.project
    const video = project.videos[0]
    const baseline = project.exportFiles()
    const history = createCourseHistory(project)
    await history.doAction({ name: { en: 'Edit program', zh: '编辑程序' } }, () => {
      project.setCourseCode('onStart => { showVideo "step-to" }')
    })
    await history.undo()
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(project.videos[0]).toBe(video)
    const restored = project.exportFiles()
    expect(restored['assets/videos/step-to/index.json']).toBe(baseline['assets/videos/step-to/index.json'])
    expect(project.courseCode).toBe('onStart => {}')
    project.dispose()
  })
})
