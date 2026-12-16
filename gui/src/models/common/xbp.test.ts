import { describe, it, expect, vi } from 'vitest'
import { DefaultException } from '@/utils/exception'
import { Sprite } from '../game/sprite'
import { Animation } from '../game/animation'
import { Sound } from '../game/sound'
import { Costume } from '../game/costume'
import { fromText, toText } from './file'
import { GameProject } from '../game/project'
import { ProjectExtraSettingsSource, ProjectType, Visibility } from '@/apis/project'
import { load, save } from './xbp'
import { unzip, zip } from '@/utils/zip'

vi.mock('@/apis/aigc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/aigc')>()),
  generateProjectDescription: vi.fn().mockResolvedValue('Mocked project description for testing')
}))

function mockFile(name = 'mocked', type = 'text/plain') {
  return fromText(name, Math.random() + '', { type })
}

function makeProject(name?: string, screenshotTaker = async () => mockFile()) {
  const project = new GameProject(undefined, name)
  const sound = new Sound('sound', mockFile())
  project.addSound(sound)

  const sprite = new Sprite('MySprite')
  const costume = new Costume('default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(`a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  project.addSprite(sprite)
  project.bindScreenshotTaker(screenshotTaker)
  return project
}

async function rewriteBuilderMetadata(
  projectFile: File,
  rewrite: (metadata: Record<string, unknown>) => Record<string, unknown>
) {
  const arrayBuffer = await projectFile.arrayBuffer()
  const unzipped = await unzip(new Uint8Array(arrayBuffer))
  const metadataFileName = 'builder-meta.json'
  const metadataBytes = unzipped[metadataFileName]
  expect(metadataBytes).toBeDefined()
  const metadata = JSON.parse(new TextDecoder().decode(metadataBytes)) as Record<string, unknown>
  unzipped[metadataFileName] = new TextEncoder().encode(JSON.stringify(rewrite(metadata)))
  const zipped = await zip(unzipped)
  return new File([zipped], projectFile.name, { type: projectFile.type })
}

describe('save', () => {
  it.each([
    [ProjectType.GuidedLesson, 'guided-lesson'],
    [ProjectType.PlaygroundLesson, 'playground-lesson']
  ] as const)('round-trips the %s project type', async (type, expected) => {
    const file = await save({ type }, {})
    expect((await load(file)).metadata.type).toBe(expected)
  })

  it('should get xbp file correctly', async () => {
    const project = makeProject('test')
    const { metadata, files } = await project.export()
    const projectFile = await save(metadata, files)
    expect(projectFile.name).toBe('test.xbp')
  })
})

describe('save & load', () => {
  it('should save & load project correctly', async () => {
    const project = makeProject('test')
    const { metadata, files } = await project.export()
    const projectFile = await save(metadata, files)
    const loaded = await load(projectFile)
    const project2 = new GameProject(undefined, 'test2')
    await project2.load(loaded)
    expect(project2.name).toBe('test2')
    expect(project2.sprites.length).toBe(1)
    expect(project2.sounds.length).toBe(1)
  })

  it('should save & load project with metadata correctly', async () => {
    const project = makeProject('test')
    project.setDisplayName('Test Project')
    project.setDescription('test description')
    project.setInstructions('test instructions')
    const { metadata, files } = await project.export()
    const projectFile = await save(metadata, files)
    const loaded = await load(projectFile)
    const project2 = new GameProject(undefined, 'test2')
    await project2.load(loaded)
    expect(project2.name).toBe('test2')
    expect(project2.type).toBe(ProjectType.Game)
    expect(project2.displayName).toBe('Test Project')
    expect(project2.description).toBe('test description')
    expect(project2.instructions).toBe('test instructions')
  })

  it('imports portable metadata without replacing the destination identity', async () => {
    const file = await save({ type: ProjectType.Game, displayName: 'Imported' }, {})
    const archive = await rewriteBuilderMetadata(file, (metadata) => ({
      ...metadata,
      owner: 'someone-else',
      name: 'other-project',
      id: 'other-id',
      revision: 100,
      visibility: 'public',
      releaseCount: 10
    }))
    const project = new GameProject('alice', 'destination')
    project.setMetadata({
      id: 'destination-id',
      revision: 2,
      visibility: Visibility.Private,
      releaseCount: 1,
      description: 'Old description',
      instructions: 'Old instructions',
      extraSettings: { source: ProjectExtraSettingsSource.Manual },
      thumbnail: mockFile('old-cover.png', 'image/png')
    })
    try {
      await project.load(await load(archive))
      expect(project.metadata).toMatchObject({
        owner: 'alice',
        name: 'destination',
        id: 'destination-id',
        revision: 2,
        visibility: Visibility.Private,
        releaseCount: 1,
        displayName: 'Imported',
        description: '',
        instructions: '',
        extraSettings: {},
        thumbnail: null
      })
      expect(project.extraSettings).toEqual({})
    } finally {
      project.dispose()
    }
  })

  it('should default missing metadata type to game when loading', async () => {
    const project = makeProject('test')
    const { metadata, files } = await project.export()
    const projectFile = await save(metadata, files)
    const legacyProjectFile = await rewriteBuilderMetadata(projectFile, (builderMetadata) => {
      const { type: _type, ...rest } = builderMetadata
      return rest
    })

    const loaded = await load(legacyProjectFile)
    const project2 = new GameProject(undefined, 'test2')
    await project2.load(loaded)

    expect(project2.type).toBe(ProjectType.Game)
  })

  it('should reject unsupported metadata type when loading', async () => {
    const project = makeProject('test')
    const { metadata, files } = await project.export()
    const projectFile = await save(metadata, files)
    const invalidProjectFile = await rewriteBuilderMetadata(projectFile, (builderMetadata) => ({
      ...builderMetadata,
      type: 'unknown'
    }))

    await expect(load(invalidProjectFile)).rejects.toBeInstanceOf(DefaultException)
    await expect(load(invalidProjectFile)).rejects.toMatchObject({
      userMessage: {
        en: 'The project type "unknown" is not supported.',
        zh: '该项目类型暂不支持：unknown。'
      }
    })
  })

  it('should save & load project with thumbnail correctly', async () => {
    const thumbnail = mockFile('thumbnail', 'image/jpeg')
    const project = makeProject('test', async () => thumbnail)
    await project['updateThumbnail']()
    const { metadata, files } = await project.export()
    const projectFile = await save(metadata, files)
    const loaded = await load(projectFile)
    const project2 = new GameProject(undefined, 'test2')
    await project2.load(loaded)

    expect(await toText(project2.thumbnail!)).toBe(await toText(thumbnail))
    expect(project2.thumbnail!.type).toBe('image/jpeg')
  })
})
