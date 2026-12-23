import { describe, expect, it } from 'vitest'

import { ProjectType } from '@/apis/project'
import type { PartialMetadata } from '@/models/project'
import { fromConfig, fromText, toConfig, toText, type Files } from '@/models/common/file'
import { Sprite } from '@/models/game/sprite'
import { mainLessonFilePath, PlaygroundLessonProject } from './project'
import { Image } from './image'
import { Video } from './video'

function makeMetadata(): PartialMetadata {
  return {
    id: 'lesson-id',
    owner: 'teacher',
    type: ProjectType.PlaygroundLesson,
    displayName: 'Move Lita',
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z'
  }
}

function makeFiles(): Files {
  return {
    'index.json': fromConfig('index.json', {
      project: { type: 'spx', root: 'project' },
      inEditorPath: '/simple/sprites/Lita',
      copilotContext: 'Help the learner.'
    }),
    [mainLessonFilePath]: fromText(mainLessonFilePath, 'onStart => {}'),
    'project/assets/index.json': fromConfig('index.json', {}),
    'assets/videos/step-to/index.json': fromConfig('index.json', {
      path: 'step-to.mp4',
      builder_id: 'video-id',
      width: 640,
      height: 360
    }),
    'assets/videos/step-to/step-to.mp4': fromText('step-to.mp4', 'video'),
    'assets/images/map/index.json': fromConfig('index.json', { path: 'map.png', builder_id: 'image-id' }),
    'assets/images/map/map.png': fromText('map.png', 'png')
  }
}

async function loadProject() {
  const project = new PlaygroundLessonProject()
  await project.load({ metadata: makeMetadata(), files: makeFiles() })
  return project
}

describe('PlaygroundLessonProject', () => {
  it('upgrades legacy embedded content to a game and rejects a nested lesson', async () => {
    const lesson = await loadProject()
    expect(await toConfig(lesson.exportFiles()['project/builder-meta.json']!)).toMatchObject({ type: ProjectType.Game })
    const files = makeFiles()
    files['project/builder-meta.json'] = fromConfig('builder-meta.json', { type: ProjectType.GuidedLesson })
    await expect(lesson.loadFiles(files)).rejects.toThrow('Expected game')
    lesson.dispose()
  })

  it('loads lesson metadata, code, project, videos and images', async () => {
    const tutorial = await loadProject()

    expect(tutorial.metadata.id).toBe('lesson-id')
    expect(tutorial.metadata.createdAt).toBe(makeMetadata().createdAt)
    expect(tutorial.metadata.updatedAt).toBe(makeMetadata().updatedAt)
    expect(tutorial.project.owner).toBeUndefined()
    expect(tutorial.lessonCode).toBe('onStart => {}')
    expect(tutorial.videos.map((video) => video.name)).toEqual(['step-to'])
    expect(tutorial.videos[0]._project).toBe(tutorial)
    expect(tutorial.images.map((image) => image.name)).toEqual(['map'])
    expect(tutorial.images[0]._project).toBe(tutorial)
  })

  it('writes lesson code and owned SPX project state', async () => {
    const tutorial = await loadProject()
    tutorial.setLessonCode('onStart => { showVideo "step-to" }')
    tutorial.project.addSprite(new Sprite('Lita'))

    const files = tutorial.exportFiles()
    expect(await toText(files[mainLessonFilePath]!)).toBe('onStart => { showVideo "step-to" }')
    expect(await toConfig(files['project/assets/index.json']!)).toBeDefined()

    const reloaded = new PlaygroundLessonProject()
    await reloaded.loadFiles(files)
    expect(reloaded.project.sprites.map((sprite) => sprite.name)).toEqual(['Lita'])
  })

  it('keeps the embedded SPX project while reloading files', async () => {
    const tutorial = await loadProject()
    const project = tutorial.project

    await tutorial.loadFiles(makeFiles())

    expect(tutorial.project).toBe(project)
  })

  it('keys the embedded SPX project by its Playground Lesson Project ID', async () => {
    const tutorial = await loadProject()
    expect(tutorial.project.key).toBe(`playground-lesson:${makeMetadata().id}`)
    tutorial.setMetadata({ displayName: 'Updated title' })
    expect(tutorial.project.key).toBe(`playground-lesson:${makeMetadata().id}`)
    expect(new PlaygroundLessonProject().project.key).toBeNull()
  })

  it('loads and exports metadata with files', async () => {
    const tutorial = await loadProject()
    tutorial.setMetadata({ displayName: 'Updated title', updatedAt: '2026-01-03T00:00:00Z' })

    const serialized = await tutorial.export()
    expect(serialized.metadata).toEqual({
      ...makeMetadata(),
      displayName: 'Updated title',
      updatedAt: '2026-01-03T00:00:00Z'
    })
    expect(await toText(serialized.files[mainLessonFilePath]!)).toBe('onStart => {}')
  })

  it('exports after transactions of the lesson and of the embedded project', async () => {
    const tutorial = await loadProject()
    const order: string[] = []
    const lessonEdit = tutorial.mutex.runExclusive(async () => {
      await Promise.resolve()
      tutorial.setLessonCode('onStart => { showVideo "step-to" }')
      order.push('lesson')
    })
    const projectEdit = tutorial.project.mutex.runExclusive(async () => {
      await Promise.resolve()
      tutorial.project.addSprite(new Sprite('Lita'))
      order.push('project')
    })

    const { files } = await tutorial.export()
    await Promise.all([lessonEdit, projectEdit])

    expect(order).toEqual(['lesson', 'project'])
    expect(await toText(files[mainLessonFilePath]!)).toBe('onStart => { showVideo "step-to" }')
    expect(Object.keys(files)).toContain('project/assets/sprites/Lita/index.json')
  })

  it('adds and removes videos and images using their IDs', async () => {
    const tutorial = await loadProject()
    const video = new Video('another', fromText('another.mp4', 'another'))
    const image = new Image('another', fromText('another.png', 'another'))
    tutorial.addVideo(video)
    tutorial.addImage(image)
    expect(video._project).toBe(tutorial)
    expect(image._project).toBe(tutorial)

    tutorial.removeVideo(video.id)
    tutorial.removeImage(image.id)
    expect(video._project).toBeNull()
    expect(image._project).toBeNull()
    expect(tutorial.videos.map((v) => v.name)).toEqual(['step-to'])
    expect(tutorial.images.map((i) => i.name)).toEqual(['map'])
  })

  it('checks names among resources of the same type only', async () => {
    const tutorial = await loadProject()
    const video = new Video('step-to', fromText('step-to.mp4', 'another'))
    const image = new Image('step-to', fromText('step-to.png', 'png'))

    tutorial.addVideo(video)
    tutorial.addImage(image)

    expect(video.name).toBe('step-to2')
    expect(image.name).toBe('step-to')
  })

  it('reloads a lesson whose resources were renamed, added and edited', async () => {
    const tutorial = await loadProject()
    tutorial.videos[0].setName('intro')
    tutorial.images[0].setFile(fromText('map.jpg', 'jpg'))
    tutorial.addVideo(new Video('outro', fromText('outro.webm', 'outro')))

    const reloaded = new PlaygroundLessonProject()
    await reloaded.loadFiles(tutorial.exportFiles())

    expect(reloaded.videos.map((v) => v.name).sort()).toEqual(['intro', 'outro'])
    expect(await toText(reloaded.videos.find((v) => v.name === 'intro')!.file)).toBe('video')
    expect(await toText(reloaded.images[0].file)).toBe('jpg')
  })

  it('does not keep files it has no part for', async () => {
    const files = makeFiles()
    files['notes.md'] = fromText('notes.md', 'notes')
    files['assets/texts/note/index.json'] = fromConfig('index.json', { path: 'note.txt' })
    const tutorial = new PlaygroundLessonProject()
    await tutorial.load({ metadata: makeMetadata(), files })

    const exported = Object.keys(tutorial.exportFiles())
    expect(exported).not.toContain('notes.md')
    expect(exported).not.toContain('assets/texts/note/index.json')
  })

  it('reloads the embedded project when its files changed', async () => {
    const tutorial = await loadProject()
    const files = tutorial.exportFiles()
    tutorial.project.addSprite(new Sprite('Lita'))

    await tutorial.loadFiles(files)

    expect(tutorial.project.sprites).toEqual([])
  })

  it('updates the config', async () => {
    const tutorial = await loadProject()
    tutorial.setConfig({ inEditorPath: '/simple/sprites/Lita/code' })

    expect(await toConfig(tutorial.exportFiles()['index.json']!)).toEqual({
      project: { type: 'spx', root: 'project' },
      inEditorPath: '/simple/sprites/Lita/code',
      copilotContext: 'Help the learner.'
    })
  })

  it('keeps the draft snapshot until an edit changes it', async () => {
    const tutorial = await loadProject()
    const files = tutorial.exportFiles()
    expect(tutorial.exportFiles()).toBe(files)
    tutorial.setLessonCode('onStart => { showVideo "step-to" }')
    expect(tutorial.exportFiles()).not.toBe(files)
  })
})
