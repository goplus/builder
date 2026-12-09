import { describe, expect, it } from 'vitest'
import { nextTick, watch } from 'vue'
import { ProjectType } from '@/apis/project'
import { fromConfig, fromText, toConfig, toText } from './common/file'
import { xbpHelpers } from './common/xbp'
import { GameProject } from './game/project'
import { GuidedCourseProject } from './guided-course/project'
import { PlaygroundCourseProject } from './playground-course/project'

describe('course project models', () => {
  it('loads, edits and round-trips a Guided project through the shared project contract', async () => {
    const project = new GuidedCourseProject()
    project.setMetadata({
      owner: 'curator',
      name: 'lesson',
      revision: 4,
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
    expect(project.revision).toBe(4)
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
    const metadata = { type: project.type, owner: 'teacher', name: 'lesson', revision: 6 }
    const files = {
      'index.json': fromConfig('index.json', {
        project: { type: 'spx', root: 'exercise' },
        copilotContext: '',
        inEditorPath: ''
      }),
      'main_course.gox': fromText('main_course.gox', 'playVideo "story%25"'),
      'exercise/assets/index.json': fromConfig('index.json', { fontPreferences: ['default'] }),
      'exercise/main.spx': fromText('main.spx', 'println "Hello"'),
      'assets/images/封面%2F.1/index.json': fromConfig('index.json', { path: 'media/original.svg' }),
      'assets/images/封面%2F.1/media/original.svg': fromText('original.svg', '<svg/>'),
      'assets/videos/story%25/index.json': fromConfig('index.json', { path: 'original.webm', width: 640, height: 360 }),
      'assets/videos/story%25/original.webm': fromText('original.webm', 'video')
    }
    await project.load({ metadata, files: { ...files, 'README.md': fromText('README.md', 'Repository notes') } })
    expect(project.revision).toBe(6)
    const learnerProject = project.project
    const originalVideo = project.videos[0]
    await expect(
      project.loadFiles({ ...files, 'assets/images/封面%2F.1/index.json': fromConfig('index.json', {}) })
    ).rejects.toThrow()
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(project.videos[0]).toBe(originalVideo)
    const loaded = project.exportFiles()
    expect(loaded['README.md']).toBeUndefined()
    expect(loaded['exercise/assets/index.json']).toBeDefined()
    expect(await toText(loaded['exercise/main.spx']!)).toBe('println "Hello"')
    expect(await toText(loaded['main_course.gox']!)).toBe('playVideo "story%25"')
    const edit = project.project.mutex.runExclusive(async () => {
      await Promise.resolve()
      project.setCourseCode('playVideo "story%25"\n')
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
    expect(imported.courseCode).toBe('playVideo "story%25"\n')
    expect(imported.images[0].name).toBe('封面%2F.1')
    expect(imported.videos[0].name).toBe('story%25')
    expect(imported.images[0].file.name).toBe('image.svg')
    expect(await toText(imported.images[0].file)).toBe('<svg/>')
    expect(imported.videos[0].file.name).toBe('video.webm')
    expect(await toText(imported.videos[0].file)).toBe('video')
    expect(await toConfig(imported.exportFiles()['assets/videos/story%25/index.json']!)).toEqual({
      path: 'video.webm',
      builder_id: project.videos[0].id,
      width: 640,
      height: 360
    })
    imported.removeVideo(imported.videos[0].id)
    expect(imported.exportFiles()['assets/videos/story%25/index.json']).toBeUndefined()
    expect(imported.exportFiles()['assets/videos/story%25/video.webm']).toBeUndefined()
    imported.dispose()
    const video = project.videos[0]
    project.dispose()
    expect(video._project).toBeNull()
    expect(project.project.isDisposed).toBe(true)
  })

  it('serializes learner exports with course edits and exports the restored game when queued behind a reload', async () => {
    const course = new PlaygroundCourseProject()
    const game = course.project
    expect(game.mutex).toBe(course.mutex)

    const edit = course.mutex.runExclusive(() => game.stage.setCode('println "updated"'))
    const exported = await game.export()
    await edit
    expect(await toText(exported.files['main.spx']!)).toBe('println "updated"')

    const reload = course.mutex.runExclusive(() => course.loadFiles(course.exportFiles()))
    const queuedExport = game.export()
    await reload
    expect(await toText((await queuedExport).files['main.spx']!)).toBe('println "updated"')
    expect(course.project).toBe(game)
    expect(course.project.mutex).toBe(course.mutex)
    course.dispose()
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

    const game = new GameProject()
    await expect(game.load({ metadata: { type: guided.type }, files: {} })).rejects.toThrow(
      'Expected game project, received guided-course'
    )
    expect(game.type).toBe(ProjectType.Game)
    game.dispose()
  })
})
