import { describe, expect, it } from 'vitest'
import { nextTick, watch } from 'vue'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, toConfig, toText } from './common/file'
import { xbpHelpers } from './common/xbp'
import { SpxProject } from './spx/project'
import { GuidedCourseProject } from './guided-course/project'
import { PlaygroundCourseProject } from './playground-course/project'

describe('course project models', () => {
  it('loads, edits and round-trips a Guided project through the shared project contract', async () => {
    const project = new GuidedCourseProject()
    project.setMetadata({
      owner: 'curator',
      name: 'lesson',
      displayName: '程序的开关',
      aiDescription: 'Course summary',
      aiDescriptionHash: 'hash'
    })
    project.setEntrypoint('/editor/curator/Lita-Course-31/sprites/Lita/code')
    project.setPrompt('# 任务\n')
    const before = project.exportFiles()
    expect(project.exportFiles()).toBe(before)
    const edits: string[] = []
    const stop = watch(
      () => project.exportFiles(),
      () => edits.push(project.prompt)
    )
    project.setPrompt(project.prompt + 'Run the sample.\n')
    await nextTick()
    stop()
    expect(edits).toEqual([project.prompt])
    const serialized = await project.export()
    expect(serialized.metadata).toMatchObject({
      owner: project.owner,
      name: project.name,
      type: ProjectType.GuidedCourse
    })
    const decoded = await xbpHelpers.load(await xbpHelpers.save(serialized))
    expect(decoded.metadata.type).toBe(project.type)
    const imported = new GuidedCourseProject()
    await imported.load(decoded)
    expect(imported.metadata).toMatchObject({
      displayName: '程序的开关',
      aiDescription: 'Course summary',
      aiDescriptionHash: 'hash'
    })
    expect(imported.entrypoint).toBe(project.entrypoint)
    expect(imported.prompt).toBe(project.prompt)
  })

  it('exports the modeled Playground files across edits and waits for edits to the learner project', async () => {
    const project = new PlaygroundCourseProject()
    const metadata = { type: project.type, owner: 'teacher', name: 'lesson' }
    const files = {
      'index.json': fromConfig('index.json', {
        project: { type: 'spx', root: 'exercise' },
        copilotContext: '',
        inEditorPath: ''
      }),
      'main_course.gox': fromText('main_course.gox', 'playVideo "story"'),
      'exercise/assets/index.json': fromConfig('index.json', { fontPreferences: ['default'] }),
      'exercise/main.spx': fromText('main.spx', 'println "Hello"'),
      'assets/videos/story/index.json': fromConfig('index.json', { path: 'original.webm' }),
      'assets/videos/story/original.webm': fromText('original.webm', 'video')
    }
    await project.load({ metadata, files: { ...files, 'README.md': fromText('README.md', 'Repository notes') } })
    const learnerProject = project.project
    const originalVideo = project.videos[0]
    await expect(
      project.loadFiles({ ...files, 'assets/images/cover/index.json': fromConfig('index.json', {}) })
    ).rejects.toThrow()
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(project.videos[0]).toBe(originalVideo)
    const loaded = project.exportFiles()
    expect(loaded['README.md']).toBeUndefined()
    expect(loaded['exercise/assets/index.json']).toBeDefined()
    expect(await toText(loaded['exercise/main.spx']!)).toBe('println "Hello"')
    expect(await toText(loaded['main_course.gox']!)).toBe('playVideo "story"')
    const edit = project.project.mutex.runExclusive(async () => {
      await Promise.resolve()
      project.setCourseCode('playVideo "story"\n')
    })
    const exported = await project.export()
    await edit
    expect(exported.files).not.toBe(loaded)
    expect(project.exportFiles()).toBe(exported.files)
    expect(Object.keys(exported.files).sort()).toEqual(Object.keys(loaded).sort())
    const decoded = await xbpHelpers.load(await xbpHelpers.save(exported))
    expect(decoded.metadata.type).toBe(project.type)
    const imported = new PlaygroundCourseProject()
    await imported.load(decoded)
    expect(imported.courseCode).toBe('playVideo "story"\n')
    expect(imported.videos[0].file.name).toBe('original.webm')
    expect(await toConfig(imported.exportFiles()['assets/videos/story/index.json']!)).toEqual({
      path: 'original.webm',
      builder_id: project.videos[0].id
    })
    imported.removeVideo(imported.videos[0].id)
    expect(imported.exportFiles()['assets/videos/story/index.json']).toBeUndefined()
    expect(imported.exportFiles()['assets/videos/story/original.webm']).toBeUndefined()
    imported.dispose()
    const video = project.videos[0]
    project.dispose()
    expect(video._project).toBeNull()
    expect(project.project.isDisposed).toBe(true)
  })

  it('keeps a loaded project intact after an invalid import', async () => {
    const guided = new GuidedCourseProject()
    guided.setPrompt('original')
    await expect(guided.load({ metadata: { type: ProjectType.Game }, files: {} })).rejects.toThrow()
    expect(guided.prompt).toBe('original')
    const playground = new PlaygroundCourseProject()
    const before = playground.project
    await expect(playground.load({ metadata: { name: 'invalid' }, files: {} })).rejects.toThrow()
    expect(playground.project).toBe(before)
    expect(playground.name).toBeUndefined()
    playground.dispose()

    const game = new SpxProject()
    await expect(game.load({ metadata: { type: guided.type }, files: {} })).rejects.toThrow(
      'Expected game project, received guided-course'
    )
    expect(game.type).toBe(ProjectType.Game)
    game.dispose()
  })
})
