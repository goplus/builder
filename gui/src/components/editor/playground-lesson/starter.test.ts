import { describe, expect, it } from 'vitest'
import { FS } from '@/models/common/fs'

import { fromConfig, toText, type Files } from '@/models/common/file'
import { configFilePath, mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { createStarterLessonFiles } from './starter'

/** The smallest SPX project that loads, standing in for the default project the app builds. */
function projectFiles(): Files {
  return { 'assets/index.json': fromConfig('index.json', {}) }
}

describe('createStarterLessonFiles', () => {
  it('produces a lesson the editor can open', async () => {
    const files = createStarterLessonFiles(projectFiles())

    const project = new PlaygroundLessonProject(new FS())
    await project.load({ metadata: project.export().metadata, files })

    expect(project.config).toEqual({
      project: { type: 'spx', root: 'project' },
      inEditorPath: '',
      copilotContext: ''
    })
    // Everything a new lesson carries is part of the model, so saving it keeps all of it.
    expect(Object.keys(project.export().files)).toEqual(expect.arrayContaining(Object.keys(files)))
    expect(project.videos).toEqual([])
  })

  it('starts the author with a program that only uses calls a lesson can rely on', async () => {
    const files = createStarterLessonFiles(projectFiles())
    const program = await toText(files[mainLessonFilePath]!)

    expect(program).toContain('onStart')
    expect(program).toContain('showMessage')
    expect(program).toContain('completeWith')
    // Calls no host implements yet would make the first Preview fail on a lesson the author never wrote.
    for (const unsupported of ['showPrelude', 'showVideo', 'filterAPIs', 'Spotlight.', 'Copilot.']) {
      expect(program).not.toContain(unsupported)
    }
  })

  it('gives the learner a project to work in', async () => {
    const files = createStarterLessonFiles(projectFiles())
    const paths = Object.keys(files)

    expect(paths).toContain(configFilePath)
    expect(paths).toContain(mainLessonFilePath)
    expect(paths.some((path) => path.startsWith('project/'))).toBe(true)
  })
})
