import { describe, expect, it } from 'vitest'
import { nextTick, watch } from 'vue'
import { ProjectType } from '@/apis/project'
import { FS } from './common/fs'
import { fromConfig, fromText, toConfig, toText } from './common/file'
import { xbpHelpers } from './common/xbp'
import { GameProject } from './game/project'
import { GuidedLessonProject } from './guided-lesson/project'
import { PlaygroundLessonProject } from './playground-lesson/project'

describe('lesson project models', () => {
  it('loads, edits and round-trips a Guided project through the shared project contract', async () => {
    const project = new GuidedLessonProject(new FS())
    project.setDisplayName('程序的开关')
    project.setAIDescription('Lesson summary', 'hash')
    project.setEntrypoint('/editor/curator/Lita-Course-31/sprites/Lita/code')
    project.setPrompt('# 任务\n')
    const before = project.export().files
    expect(project.export().files).toBe(before)
    const edits: string[] = []
    const stop = watch(
      () => project.export().files,
      () => edits.push(project.prompt)
    )
    project.setPrompt(project.prompt + 'Run the sample.\n')
    await nextTick()
    stop()
    expect(edits).toEqual([project.prompt])
    const serialized = project.export()
    expect(serialized.metadata).toMatchObject({
      type: ProjectType.GuidedLesson
    })
    const decoded = await xbpHelpers.load(await xbpHelpers.save(serialized))
    expect(decoded.metadata.type).toBe(project.type)
    const imported = new GuidedLessonProject(new FS())
    await imported.load(decoded)
    expect(imported.export().metadata).toMatchObject({
      displayName: '程序的开关',
      aiDescription: 'Lesson summary',
      aiDescriptionHash: 'hash'
    })
    expect(imported.entrypoint).toBe(project.entrypoint)
    expect(imported.prompt).toBe(project.prompt)
  })

  it('exports the modeled Playground files across edits', async () => {
    const project = new PlaygroundLessonProject(new FS())
    const metadata = project.export().metadata
    const files = {
      'index.json': fromConfig('index.json', {
        project: { type: 'spx', root: 'exercise' },
        copilotContext: '',
        inEditorPath: ''
      }),
      'main_lesson.gox': fromText('main_lesson.gox', 'playVideo "story%25"'),
      'exercise/assets/index.json': fromConfig('index.json', { fontPreferences: ['default'] }),
      'exercise/main.spx': fromText('main.spx', 'println "Hello"'),
      'assets/images/封面%2F.1/index.json': fromConfig('index.json', { path: 'media/original.svg' }),
      'assets/images/封面%2F.1/media/original.svg': fromText('original.svg', '<svg/>'),
      'assets/videos/story%25/index.json': fromConfig('index.json', { path: 'original.webm', width: 640, height: 360 }),
      'assets/videos/story%25/original.webm': fromText('original.webm', 'video')
    }
    await project.load({ metadata, files: { ...files, 'README.md': fromText('README.md', 'Repository notes') } })
    const learnerProject = project.project
    const originalVideo = project.videos[0]
    await expect(
      project.load({
        metadata,
        files: { ...files, 'assets/images/封面%2F.1/index.json': fromConfig('index.json', {}) }
      })
    ).rejects.toThrow()
    expect(project.project).toBe(learnerProject)
    expect(learnerProject.isDisposed).toBe(false)
    expect(project.videos[0]).toBe(originalVideo)
    const loaded = project.export().files
    expect(await toText(loaded['README.md']!)).toBe('Repository notes')
    expect(loaded['exercise/assets/index.json']).toBeDefined()
    expect(await toText(loaded['exercise/main.spx']!)).toBe('println "Hello"')
    expect(await toText(loaded['main_lesson.gox']!)).toBe('playVideo "story%25"')
    project.setLessonCode('playVideo "story%25"\n')
    const exported = project.export()
    expect(exported.files).not.toBe(loaded)
    expect(project.export().files).toBe(exported.files)
    expect(Object.keys(exported.files).sort()).toEqual(Object.keys(loaded).sort())
    const decoded = await xbpHelpers.load(await xbpHelpers.save(exported))
    expect(decoded.metadata.type).toBe(project.type)
    const imported = new PlaygroundLessonProject(new FS())
    await imported.load(decoded)
    expect(imported.lessonCode).toBe('playVideo "story%25"\n')
    expect(imported.images[0].name).toBe('封面%2F.1')
    expect(imported.videos[0].name).toBe('story%25')
    expect(imported.images[0].file.name).toBe('original.svg')
    expect(await toText(imported.images[0].file)).toBe('<svg/>')
    expect(imported.videos[0].file.name).toBe('original.webm')
    expect(await toText(imported.videos[0].file)).toBe('video')
    expect(await toConfig(imported.export().files['assets/videos/story%25/index.json']!)).toEqual({
      path: 'original.webm',
      width: 640,
      height: 360
    })
    imported.removeVideo(imported.videos[0].id)
    expect(imported.export().files['assets/videos/story%25/index.json']).toBeUndefined()
    expect(imported.export().files['assets/videos/story%25/original.webm']).toBeUndefined()
    imported.dispose()
    const video = project.videos[0]
    project.dispose()
    expect(video._project).toBeNull()
    expect(project.project.isDisposed).toBe(true)
  })

  it('round-trips independent metadata at the embedded root and clears it for a legacy game', async () => {
    const lesson = new PlaygroundLessonProject(new FS())
    lesson.setConfig({ project: { type: 'spx', root: 'exercise' } })
    lesson.setDisplayName('Lesson')
    lesson.setAIDescription('Outer', 'outer')
    const game = lesson.project
    const initial = game.export()
    const legacyFiles = { ...lesson.export().files }
    delete legacyFiles['exercise/builder-meta.json']
    const original = lesson.export().files
    game.setDisplayName('Inner')
    game.setDescription('Game description')
    game.setInstructions('Run')
    game.setThumbnail(fromText('game.png', 'picture'))
    game.setAIDescription('Game', 'inner')
    expect(lesson.export().files).not.toBe(original)
    const serialized = lesson.export()
    expect(await toConfig(serialized.files['exercise/builder-meta.json']!)).toMatchObject({
      type: ProjectType.Game,
      displayName: 'Inner',
      description: 'Game description',
      instructions: 'Run'
    })
    const opened = new PlaygroundLessonProject(new FS())
    await opened.load(await xbpHelpers.load(await xbpHelpers.save(serialized)))
    expect(opened.export().metadata).toMatchObject({
      displayName: 'Lesson',
      aiDescription: 'Outer',
      aiDescriptionHash: 'outer'
    })
    expect(opened.project.export().metadata).toMatchObject({
      displayName: 'Inner',
      aiDescription: 'Game',
      aiDescriptionHash: 'inner'
    })
    expect(opened.project).not.toHaveProperty('owner')
    expect(await toText(opened.project.thumbnail!)).toBe('picture')
    await opened.load({ metadata: opened.export().metadata, files: legacyFiles })
    expect(opened.project.export().metadata).toEqual(initial.metadata)
    expect(opened.displayName).toBe('Lesson')
    opened.dispose()
    lesson.dispose()
  })

  it('keeps a loaded project intact after an invalid import', async () => {
    const guided = new GuidedLessonProject(new FS())
    guided.setPrompt('original')
    await expect(
      guided.load({ metadata: { ...guided.export().metadata, type: ProjectType.Game }, files: {} })
    ).rejects.toThrow()
    expect(guided.prompt).toBe('original')
    const playground = new PlaygroundLessonProject(new FS())
    const before = playground.project
    await expect(
      playground.load({ metadata: { ...playground.export().metadata, displayName: 'invalid' }, files: {} })
    ).rejects.toThrow()
    expect(playground.project).toBe(before)
    expect(playground.displayName).toBe('')
    playground.dispose()

    const game = new GameProject(new FS())
    await expect(game.load({ metadata: guided.export().metadata, files: {} })).rejects.toThrow(
      'Expected game project, received guided-lesson'
    )
    expect(game.type).toBe(ProjectType.Game)
    game.dispose()
  })
})
