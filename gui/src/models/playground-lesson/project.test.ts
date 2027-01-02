import { describe, expect, it } from 'vitest'

import { ProjectType } from '@/apis/project'
import { FS } from '../common/fs'
import { cloudKey, defaultProjectMetadata } from '@/models/project'
import { fromConfig, fromText, toConfig, toText, type Files } from '@/models/common/file'
import { Sprite } from '@/models/game/sprite'
import { mainLessonFilePath, PlaygroundLessonProject } from './project'
import { Image } from './image'
import { Video } from './video'

function makeMetadata() {
  return { ...defaultProjectMetadata, type: ProjectType.PlaygroundLesson, displayName: 'Move Lita' }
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
  const project = new PlaygroundLessonProject(new FS())
  await project.load({ metadata: makeMetadata(), files: makeFiles() })
  return project
}

describe('PlaygroundLessonProject', () => {
  it('loads lesson metadata, code, project, videos and images', async () => {
    const tutorial = await loadProject()

    expect(tutorial.export().metadata).toEqual(makeMetadata())
    expect(tutorial.project).not.toHaveProperty('owner')
    expect(tutorial.videos.map((video) => video.name)).toEqual(['step-to'])
    expect(tutorial.videos[0]._project).toBe(tutorial)
    expect(tutorial.images.map((image) => image.name)).toEqual(['map'])
    expect(tutorial.images[0]._project).toBe(tutorial)
  })

  it('writes lesson code and owned SPX project state', async () => {
    const tutorial = await loadProject()
    tutorial.setLessonCode('onStart => { showVideo "step-to" }')
    tutorial.project.addSprite(new Sprite(new FS(), 'Lita'))

    const files = tutorial.export().files
    expect(await toText(files[mainLessonFilePath]!)).toBe('onStart => { showVideo "step-to" }')
    expect(await toConfig(files['project/assets/index.json']!)).toBeDefined()

    const reloaded = new PlaygroundLessonProject(new FS())
    await reloaded.load(tutorial.export())
    expect(reloaded.project.sprites.map((sprite) => sprite.name)).toEqual(['Lita'])
  })

  it('keeps the embedded SPX project while reloading files', async () => {
    const tutorial = await loadProject()
    const project = tutorial.project

    await tutorial.load({ metadata: tutorial.export().metadata, files: makeFiles() })

    expect(tutorial.project).toBe(project)
  })

  it('derives the embedded game key from the lesson without copying it through snapshots', async () => {
    const source = await loadProject()
    expect(source.key).toBeNull()
    expect(source.project.key).toBeNull()
    const lesson = new PlaygroundLessonProject(new FS(), cloudKey('1'))
    await lesson.load(source.export())
    expect(lesson.key).toBe('project:1')
    expect(lesson.project.key).toBe('project:1/game')
  })

  it('loads and exports metadata with files', async () => {
    const tutorial = await loadProject()
    tutorial.setDisplayName('Updated title')

    const serialized = tutorial.export()
    expect(serialized.metadata).toEqual({
      ...makeMetadata(),
      displayName: 'Updated title'
    })
    expect(await toText(serialized.files[mainLessonFilePath]!)).toBe('onStart => {}')
  })

  it('exports changes to the lesson and its embedded game together', async () => {
    const tutorial = await loadProject()
    tutorial.setLessonCode('onStart => { showVideo "step-to" }')
    tutorial.project.addSprite(new Sprite(new FS(), 'Lita'))
    const { files } = tutorial.export()
    expect(await toText(files[mainLessonFilePath]!)).toBe('onStart => { showVideo "step-to" }')
    expect(Object.keys(files)).toContain('project/assets/sprites/Lita/index.json')
  })

  it('adds and removes videos and images using their IDs', async () => {
    const tutorial = await loadProject()
    const video = new Video(new FS(), 'another', fromText('another.mp4', 'another'))
    const image = new Image(new FS(), 'another', fromText('another.png', 'another'))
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
    const video = new Video(new FS(), 'step-to', fromText('step-to.mp4', 'another'))
    const image = new Image(new FS(), 'step-to', fromText('step-to.png', 'png'))

    tutorial.addVideo(video)
    tutorial.addImage(image)

    expect(video.name).toBe('step-to2')
    expect(image.name).toBe('step-to')
  })

  it('reloads a lesson whose resources were renamed, added and edited', async () => {
    const tutorial = await loadProject()
    tutorial.videos[0].setName('intro')
    tutorial.images[0].setFile(fromText('map.jpg', 'jpg'))
    tutorial.addVideo(new Video(new FS(), 'outro', fromText('outro.webm', 'outro')))

    const reloaded = new PlaygroundLessonProject(new FS())
    await reloaded.load(tutorial.export())

    expect(reloaded.videos.map((v) => v.name).sort()).toEqual(['intro', 'outro'])
    expect(await toText(reloaded.videos.find((v) => v.name === 'intro')!.file)).toBe('video')
    expect(await toText(reloaded.images[0].file)).toBe('jpg')
  })

  it('keeps supporting files at their original paths', async () => {
    const files = makeFiles()
    files['notes.md'] = fromText('notes.md', 'notes')
    files['assets/texts/note/index.json'] = fromConfig('index.json', { path: 'note.txt' })
    const tutorial = new PlaygroundLessonProject(new FS())
    await tutorial.load({ metadata: makeMetadata(), files })

    const exported = tutorial.export().files
    expect(exported['notes.md']).toBe(files['notes.md'])
    expect(exported['assets/texts/note/index.json']).toBe(files['assets/texts/note/index.json'])
  })

  it('reloads the embedded project when its files changed', async () => {
    const tutorial = await loadProject()
    const files = tutorial.export().files
    tutorial.project.addSprite(new Sprite(new FS(), 'Lita'))

    await tutorial.load({ metadata: tutorial.export().metadata, files })

    expect(tutorial.project.sprites).toEqual([])
  })

  it('updates the config', async () => {
    const tutorial = await loadProject()
    tutorial.setConfig({ inEditorPath: '/simple/sprites/Lita/code' })

    expect(await toConfig(tutorial.export().files['index.json']!)).toEqual({
      project: { type: 'spx', root: 'project' },
      inEditorPath: '/simple/sprites/Lita/code',
      copilotContext: 'Help the learner.'
    })
  })

  it('keeps the draft snapshot until an edit changes it', async () => {
    const tutorial = await loadProject()
    const files = tutorial.export().files
    expect(tutorial.export().files).toBe(files)
    tutorial.setLessonCode('onStart => { showVideo "step-to" }')
    expect(tutorial.export().files).not.toBe(files)
  })
})
