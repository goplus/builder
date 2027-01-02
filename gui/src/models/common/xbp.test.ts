import { describe, it, expect, vi } from 'vitest'
import { DefaultException } from '@/utils/exception'
import { FS } from './fs'
import { Sprite } from '../game/sprite'
import { Animation } from '../game/animation'
import { Sound } from '../game/sound'
import { Costume } from '../game/costume'
import { fromText, toText } from './file'
import { GameProject } from '../game/project'
import { ProjectExtraSettingsSource, ProjectType } from '@/apis/project'
import { defaultProjectMetadata } from '../project'
import { load, save } from './xbp'
import { unzip, zip } from '@/utils/zip'

vi.mock('@/apis/aigc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/aigc')>()),
  generateProjectDescription: vi.fn().mockResolvedValue('Mocked project description for testing')
}))

function mockFile(name = 'mocked', type = 'text/plain') {
  return fromText(name, Math.random() + '', { type })
}

function makeProject(name?: string) {
  const project = new GameProject(new FS())
  if (name) project.setDisplayName(name)
  const sound = new Sound(new FS(), 'sound', mockFile())
  project.addSound(sound)

  const sprite = new Sprite(new FS(), 'MySprite')
  const costume = new Costume(new FS(), 'default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(new FS(), `a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  project.addSprite(sprite)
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
  it('omits empty AI files and restores empty strings for missing metadata', async () => {
    const file = await save({ ...defaultProjectMetadata }, {})
    const files = await unzip(new Uint8Array(await file.arrayBuffer()))
    expect(files['builder-ai-description.md']).toBeUndefined()
    expect(files['builder-ai-description.hash']).toBeUndefined()
    const legacy = await rewriteBuilderMetadata(file, () => ({ description: null, extraSettings: null }))
    expect((await load(legacy)).metadata).toEqual(defaultProjectMetadata)
  })

  it.each([
    [ProjectType.GuidedLesson, 'guided-lesson'],
    [ProjectType.PlaygroundLesson, 'playground-lesson']
  ] as const)('round-trips the %s project type', async (type, expected) => {
    const file = await save({ ...defaultProjectMetadata, type }, {})
    expect((await load(file)).metadata.type).toBe(expected)
  })

  it('should get xbp file correctly', async () => {
    const project = makeProject('test')
    const { metadata, files } = project.export()
    const projectFile = await save(metadata, files)
    expect(projectFile.name).toBe('test.xbp')
  })
})

describe('save & load', () => {
  it('should save & load project correctly', async () => {
    const project = makeProject('test')
    const { metadata, files } = project.export()
    const projectFile = await save(metadata, files)
    const loaded = await load(projectFile)
    const project2 = new GameProject(new FS())
    await project2.load(loaded)
    expect(project2).not.toHaveProperty('name')
    expect(project2.sprites.length).toBe(1)
    expect(project2.sounds.length).toBe(1)
  })

  it('should save & load project with metadata correctly', async () => {
    const project = makeProject('test')
    project.setDisplayName('Test Project')
    project.setDescription('test description')
    project.setInstructions('test instructions')
    const { metadata, files } = project.export()
    const projectFile = await save(metadata, files)
    const loaded = await load(projectFile)
    const project2 = new GameProject(new FS())
    await project2.load(loaded)
    expect(project2).not.toHaveProperty('name')
    expect(project2.type).toBe(ProjectType.Game)
    expect(project2.displayName).toBe('Test Project')
    expect(project2.description).toBe('test description')
    expect(project2.instructions).toBe('test instructions')
  })

  it('ignores cloud fields injected into portable metadata', async () => {
    const file = await save({ ...defaultProjectMetadata, displayName: 'Imported' }, {})
    const archive = await rewriteBuilderMetadata(file, (metadata) => ({
      ...metadata,
      owner: 'someone-else',
      name: 'other-project',
      id: 'other-id',
      revision: 100,
      visibility: 'public',
      releaseCount: 10
    }))
    const project = new GameProject(new FS())
    project.setDescription('Old description')
    project.setInstructions('Old instructions')
    project.setExtraSettings({ source: ProjectExtraSettingsSource.Manual })
    project.setThumbnail(mockFile('old-cover.png', 'image/png'))
    try {
      const serialized = await load(archive)
      for (const key of ['owner', 'name', 'id', 'revision', 'visibility', 'releaseCount']) {
        expect(serialized.metadata).not.toHaveProperty(key)
      }
      await project.load(serialized)
      expect(project.export().metadata).toMatchObject({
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
    const { metadata, files } = project.export()
    const projectFile = await save(metadata, files)
    const legacyProjectFile = await rewriteBuilderMetadata(projectFile, (builderMetadata) => {
      const { type: _type, ...rest } = builderMetadata
      return rest
    })

    const loaded = await load(legacyProjectFile)
    const project2 = new GameProject(new FS())
    await project2.load(loaded)

    expect(project2.type).toBe(ProjectType.Game)
  })

  it('should reject unsupported metadata type when loading', async () => {
    const project = makeProject('test')
    const { metadata, files } = project.export()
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
    const project = makeProject('test')
    project.setThumbnail(thumbnail)
    const { metadata, files } = project.export()
    const projectFile = await save(metadata, files)
    const loaded = await load(projectFile)
    const project2 = new GameProject(new FS())
    await project2.load(loaded)

    expect(await toText(project2.thumbnail!)).toBe(await toText(thumbnail))
    expect(project2.thumbnail!.type).toBe('image/jpeg')
  })
})
