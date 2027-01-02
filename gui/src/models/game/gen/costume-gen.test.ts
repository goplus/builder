import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ArtStyle, Perspective } from '@/apis/common'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { Facing, TaskStatus, TaskType } from '@/apis/aigc'
import * as fileHelpers from '@/models/common/file'
import { FS } from '../../common/fs'
import { mockFile, sndConfig, sndFiles } from '@/models/common/test'
import { GenState } from '@/components/editor/game/editor-state/gen'
import { makeGameProject } from '../common/test'
import { Sprite } from '../sprite'
import { Costume } from '../costume'
import { CostumeGen, type CostumeGenInits } from './costume-gen'
import { blockFirstTask, injectTaskNotFound, mockSaveFile } from './test-helpers'

const aigcMock = setupAigcMock()

function setupCostumeGen(inits?: CostumeGenInits) {
  const project = makeGameProject()
  const sprite = Sprite.create('TestSprite', '')
  project.addSprite(sprite)
  const gen = new CostumeGen(inits)
  sprite.addCostumeGen(gen)
  const genState = new GenState(project)
  return { project, sprite, gen, genState }
}

function loadCostumeGen(sprite: Sprite, ...args: Parameters<typeof CostumeGen.load>) {
  const gen = CostumeGen.load(...args)
  sprite.addCostumeGen(gen)
  return gen
}

// TODO: Consider replacing this spy by pre-filling file.meta.imgSize in test fixtures.
vi.spyOn(fileHelpers, 'getImageSize').mockReturnValue(Promise.resolve({ width: 100, height: 100 }))

describe('CostumeGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    mockSaveFile()
  })

  it('rejects an unsupported reference without replacing the selection', () => {
    const gen = new CostumeGen()
    gen.setReferenceImageSelection({ type: 'local-image', file: mockFile('reference.png') })
    const selection = gen.referenceImageSelection
    const file = mockFile('reference.svg')

    expect(() => gen.setReferenceImageSelection({ type: 'local-image', file })).toThrow(
      'unsupported reference image type'
    )
    expect(gen.referenceImageSelection).toBe(selection)
    gen.dispose()
  })

  it('encodes a costume name when using it as a directory', () => {
    const gen = new CostumeGen({
      settings: { name: 'a/b' },
      referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
    })

    const [, files] = gen.export('gen/assets/sprites/TestSprite')
    expect(Object.keys(files)).toContain('gen/assets/sprites/TestSprite/costumes/a%2Fb/reference_image.png')
    gen.dispose()
  })

  it('does not repeatedly encode a costume name across export/load cycles', () => {
    const basePath = 'gen/assets/sprites/TestSprite'
    let gen = new CostumeGen({
      settings: { name: 'a/b' },
      referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
    })

    for (let i = 0; i < 3; i++) {
      const [rawConfig, rawFiles] = gen.export(basePath)
      const files = sndFiles(rawFiles)
      expect(Object.keys(files)).toContain(`${basePath}/costumes/a%2Fb/reference_image.png`)
      expect(Object.keys(files)).not.toContain(`${basePath}/costumes/a%252Fb/reference_image.png`)

      gen = CostumeGen.load(sndConfig(rawConfig), files, basePath)
      expect(gen.name).toBe('a/b')
    }
    gen.dispose()
  })

  it('copies a result from a shared directory without changing the live costume', () => {
    const source = { name: 'cape', path: '../art/red.png', custom: 8 }
    const files = { 'art/red.png': mockFile('red.png') }
    const costume = Costume.load(source, files, { basePath: 'sprite' }, undefined, FS.fromFiles(files))
    const gen = new CostumeGen({ settings: { name: 'cape' }, result: costume })
    const [config, images] = gen.export()
    expect(config.result).toEqual({ ...source, path: 'red.png' })
    expect(images).toEqual({ 'gen/assets/costumes/cape/result/red.png': costume.img })
    expect(costume.buildConfig()).toEqual(source)
    gen.dispose()
  })

  it('should work well', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'cape', description: 'A red cape costume' }
    })
    expect(gen.settings.description).toBe('A red cape costume')
    expect(genState.getGenerateState(gen).status).toBe('initial')

    gen.setSettings({
      description: 'A blue cape costume',
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.SideScrolling,
      facing: Facing.Right
    })
    expect(gen.settings.description).toBe('A blue cape costume')

    await genState.generate(gen)
    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(genState.getMedia(gen)).not.toBeNull()

    const costume = await genState.finish(gen)
    expect(costume.name).toBe('cape')
    genState.dispose()
    project.dispose()
  })

  it('should handle errors and retry successfully', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'test', description: 'A test costume' }
    })

    // First generate attempt fails
    aigcMock.injectErrorOnce('subscribeTaskEvents', new Error('Task processing error'))
    await expect(genState.generate(gen)).rejects.toThrow('Task processing error')
    expect(genState.getGenerateState(gen).status).toBe('failed')

    // Retry generate and succeed
    await genState.generate(gen)
    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(gen.versions).toHaveLength(1)
    genState.dispose()
    project.dispose()
  })

  it('should validate costume name correctly', async () => {
    const {
      project,
      sprite,
      gen: gen1,
      genState
    } = setupCostumeGen({
      settings: { name: 'costume-1', description: 'First costume' }
    })
    await genState.generate(gen1)
    const costume1 = await genState.finish(gen1)
    sprite.addCostume(costume1)

    const gen2 = new CostumeGen({ settings: { name: 'costume-2', description: 'Second costume' } })
    sprite.addCostumeGen(gen2)
    expect(() => gen2.setName('costume-1')).toThrow()
    genState.dispose()
    project.dispose()
  })

  it('should throw error when finishing without image', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'test', description: 'A test costume' }
    })

    await expect(genState.finish(gen)).rejects.toThrow('Costume not generated yet')
    genState.dispose()
    project.dispose()
  })

  it('should allow multiple generations', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'test', description: 'A test costume' }
    })

    await genState.generate(gen)
    const firstImage = genState.getMedia(gen)
    expect(firstImage).not.toBeNull()

    gen.setSettings({ artStyle: ArtStyle.FlatDesign })
    await genState.generate(gen)
    const secondImage = genState.getMedia(gen)
    expect(secondImage).not.toBeNull()
    expect(secondImage).not.toBe(firstImage)
    expect(gen.versions).toHaveLength(2)
    genState.dispose()
    project.dispose()
  })

  it('should track finish state correctly', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'test', description: 'A test costume' }
    })

    expect(genState.getFinishState(gen).status).toBe('initial')
    expect(gen.result).toBeNull()

    await genState.generate(gen)

    const costume = await genState.finish(gen)
    expect(genState.getFinishState(gen).status).toBe('finished')
    expect(gen.result).toBe(costume)

    // Reset finish state
    genState.resetFinishState(gen)
    expect(genState.getFinishState(gen).status).toBe('initial')
    expect(gen.result).toBeNull()

    // Regenerating after finish must also clear the stale finished result
    const finishedFirst = await genState.finish(gen)
    expect(gen.result).toBe(finishedFirst)
    gen.setSettings({ name: 'regenerated-costume' })
    await genState.generate(gen)
    expect(genState.getFinishState(gen).status).toBe('initial')
    expect(gen.result).toBeNull()
    const finishedSecond = await genState.finish(gen)
    expect(finishedSecond).not.toBe(finishedFirst)
    expect(finishedSecond.name).toBe('regenerated-costume')
    genState.dispose()
    project.dispose()
  })

  it('rejects regenerating while saving costume without corrupting finish state', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'cape', description: 'A test costume' }
    })
    await genState.generate(gen)

    let finishCreate!: (costume: Costume) => void
    vi.spyOn(Costume, 'create').mockImplementationOnce(
      () =>
        new Promise<Costume>((resolve) => {
          finishCreate = resolve
        })
    )
    const saving = genState.finish(gen)
    expect(genState.getFinishState(gen).status).toBe('running')
    await expect(genState.generate(gen)).rejects.toThrow('cannot regenerate costume while saving')
    expect(genState.getFinishState(gen).status).toBe('running')
    expect(genState.getMedia(gen)).not.toBeNull()

    const created = new Costume(new FS(), 'cape', mockFile('cape.png'))
    vi.spyOn(created, 'autoFit').mockResolvedValue()
    finishCreate(created)
    await expect(saving).resolves.toBe(created)
    expect(genState.getFinishState(gen).status).toBe('finished')
    expect(gen.result).toBe(created)
    genState.dispose()
    project.dispose()
  })

  it('should cancel running costume generation', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'test', description: 'A test costume' }
    })
    const tasks = aigcMock.tasks

    const generatePromise = genState.generate(gen)
    await aigcMock.waitForTaskCount(1)
    await genState.cancel(gen)

    await expect(generatePromise).rejects.toThrow('cancelled')
    expect(genState.getGenerateState(gen).status).toBe('initial')
    const lastRecord = Array.from(tasks.values()).at(-1)
    expect(lastRecord?.task.status).toBe(TaskStatus.Cancelled)
    genState.dispose()
    project.dispose()
  })

  it('cancels a cold-restored task even while the initial probe snapshot is still pending', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'cape', description: 'A red cape' }
    })
    const release = blockFirstTask(aigcMock, TaskType.GenerateCostume)
    const pending = genState.generate(gen).catch(() => {})
    const project2 = makeGameProject()
    let genState2: GenState | null = null
    try {
      await aigcMock.waitForTaskCount(1)
      await flushPromises()
      const [taskId] = [...aigcMock.tasks.keys()]
      const [config, files] = gen.export()
      genState.dispose()

      const sprite2 = Sprite.create('TestSprite', '')
      project2.addSprite(sprite2)
      const loaded = CostumeGen.load(config, files)
      sprite2.addCostumeGen(loaded)
      genState2 = new GenState(project2)
      // Still probing before the first snapshot arrives.
      expect(genState2.getGenerateState(loaded).status).toBe('initial')

      await genState2.cancel(loaded)
      expect(aigcMock.tasks.get(taskId)?.task.status).toBe(TaskStatus.Cancelled)
    } finally {
      release()
      genState2?.dispose()
      genState.dispose()
      project2.dispose()
      project.dispose()
      await pending
    }
  })

  it('should export and load correctly after generate finished but before finish', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'cape', description: 'Generated pre-finish costume' }
    })

    await genState.generate(gen)
    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(genState.getMedia(gen)).not.toBeNull()
    expect(genState.getFinishState(gen).status).toBe('initial')

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]

    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loadedGen = loadCostumeGen(sprite2, config, files)
    const genState2 = new GenState(project2)
    await flushPromises()

    expect(genState2.getGenerateState(loadedGen).status).toBe('finished')
    expect(typeof genState2.getMedia(loadedGen)?.arrayBuffer).toBe('function')
    expect(genState2.getMedia(loadedGen)?.meta.universalUrl).toBe(genState.getMedia(gen)?.meta.universalUrl)
    expect(genState2.getFinishState(loadedGen).status).toBe('initial')
    expect(loadedGen.result).toBeNull()
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  it('should export and load correctly after finish', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'cape', description: 'A test costume export/load' }
    })

    await genState.generate(gen)
    await genState.finish(gen)

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]

    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loadedGen = loadCostumeGen(sprite2, config, files)
    const genState2 = new GenState(project2)
    await flushPromises()

    expect(loadedGen.id).toBe(gen.id)
    expect(loadedGen.settings).toEqual(gen.settings)
    expect(genState2.getGenerateState(loadedGen).status).toBe('finished')
    expect(typeof genState2.getMedia(loadedGen)?.arrayBuffer).toBe('function')

    expect(genState2.getFinishState(loadedGen).status).toBe('finished')
    expect(loadedGen.result).not.toBeNull()
    expect(loadedGen.result).not.toBe(gen.result)
    expect(loadedGen.result?.id).toBe(gen.result?.id)
    expect(loadedGen.result?.name).toBe(gen.result?.name)
    expect(loadedGen.result?.bitmapResolution).toBe(gen.result?.bitmapResolution)
    expect(typeof loadedGen.result?.img.arrayBuffer).toBe('function')
    expect(loadedGen.result?.img.meta.universalUrl).toBe(gen.result?.img.meta.universalUrl)
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  it('should export and load running generate state correctly', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'cape', description: 'Running test costume' }
    })

    let resolveTask: (() => void) | null = null
    const taskPaused = new Promise<void>((r) => {
      resolveTask = r
    })

    aigcMock.registerTaskHandler(TaskType.GenerateCostume, async function* (_task, _params, defaultHandler) {
      await taskPaused
      yield* defaultHandler()
    })

    const generatePromise = genState.generate(gen)
    await flushPromises()
    expect(genState.getGenerateState(gen).status).toBe('running')

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]

    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loadedGen = loadCostumeGen(sprite2, config, files)
    const genState2 = new GenState(project2)

    await flushPromises()
    expect(genState2.getGenerateState(loadedGen).status).toBe('running')

    resolveTask!()
    await generatePromise
    await flushPromises()

    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(genState2.getGenerateState(loadedGen).status).toBe('finished')
    expect(typeof genState2.getMedia(loadedGen)?.arrayBuffer).toBe('function')
    expect(genState2.getMedia(loadedGen)?.meta.universalUrl).toBe(genState.getMedia(gen)?.meta.universalUrl)
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  describe.each(['local-image', 'costume'])('uploading a %s reference', (reference) => {
    it.each(['cancel', 'dispose', 'cancel-and-dispose'])('does not create a task after %s', async (action) => {
      let resolveUpload!: (url: string) => void
      const upload = new Promise<string>((resolve) => {
        resolveUpload = resolve
      })
      const saveFile = mockSaveFile().mockReturnValueOnce(upload)
      const { project, sprite, gen, genState } = setupCostumeGen()
      const costume = new Costume(new FS(), 'default', mockFile('default.png'))
      sprite.addCostume(costume)
      if (reference === 'local-image')
        gen.setReferenceImageSelection({ type: 'local-image', file: mockFile('reference.png') })
      else gen.setReferenceCostume(costume.id)
      const pending = genState.generate(gen).catch((error) => error)
      await flushPromises()

      if (action !== 'dispose') await genState.cancel(gen)
      if (action !== 'cancel') genState.dispose()
      expect(saveFile.mock.calls[0][1]?.signal?.aborted).toBe(true)
      resolveUpload('kodo://mock-bucket/reference.png')
      expect(await pending).toBeInstanceOf(Error)
      expect(aigcMock.tasks.size).toBe(0)
      expect(genState.getMedia(gen)).toBeNull()
      if (action === 'cancel') {
        await genState.generate(gen)
        expect(genState.getGenerateState(gen).status).toBe('finished')
        expect(aigcMock.tasks.size).toBe(1)
      }
      genState.dispose()
      project.dispose()
    })
  })

  it('loads generated costume when the reference file is missing', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'idle' },
      referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
    })
    await genState.generate(gen)
    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    if (config.reference?.type !== 'local-image') throw new Error('local reference expected')
    delete files[config.reference.filePath]
    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loaded = loadCostumeGen(sprite2, config, files)
    const genState2 = new GenState(project2)
    await flushPromises()
    expect(loaded.referenceImageSelection).toBeNull()
    expect(genState2.getMedia(loaded)?.meta.universalUrl).toBe(genState.getMedia(gen)?.meta.universalUrl)
    expect(loaded.export()[0].versionsSerialized).toEqual(config.versionsSerialized)
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  it('persists only the selected reference image', async () => {
    const { project, sprite, gen, genState } = setupCostumeGen({
      settings: { name: 'local-ref', description: 'Local ref costume' }
    })
    const defaultCostume = new Costume(new FS(), 'default', mockFile('default.png'))
    sprite.addCostume(defaultCostume)

    const localFile = mockFile('local_character.png')
    gen.setReferenceImageSelection({ type: 'local-image', file: localFile })
    await genState.generate(gen)
    const [localReferenceTask] = [...aigcMock.tasks.values()]
    expect(localReferenceTask.params).toMatchObject({
      settings: { referenceImageUrl: 'kodo://mock-bucket/local_character.png' }
    })

    gen.setReferenceCostume(defaultCostume.id)
    expect(gen.referenceCostume).toBe(defaultCostume)
    const [config, files] = gen.export()
    expect(config.reference).toEqual({ type: 'costume', costumeId: defaultCostume.id })
    expect(files['gen/assets/costumes/local-ref/reference_image.png']).toBeUndefined()

    gen.setReferenceImageSelection(null)
    await genState.generate(gen)
    const taskRecords = [...aigcMock.tasks.values()]
    expect(taskRecords[taskRecords.length - 1].params).toMatchObject({ settings: { referenceImageUrl: null } })

    const [finalConfig, finalFiles] = gen.export()
    const loadedGen = CostumeGen.load(sndConfig(finalConfig), sndFiles(finalFiles))
    expect(loadedGen.referenceImageSelection).toBeNull()

    loadedGen.setReferenceImageSelection({ type: 'local-image', file: localFile })
    loadedGen.setReferenceImageSelection(null)
    expect(loadedGen.referenceImageSelection).toBeNull()
    loadedGen.dispose()
    genState.dispose()
    project.dispose()
  })

  it('exports and loads the reference file through the stored selection', () => {
    const file = mockFile('reference.png')
    const gen = new CostumeGen({
      settings: { name: 'reference-test' },
      referenceImageSelection: { type: 'local-image', file }
    })
    const [config, files] = gen.export()
    expect(config.reference).toEqual({ type: 'local-image', filePath: expect.any(String) })
    expect(config).not.toHaveProperty('referenceImagePath')
    if (config.reference?.type !== 'local-image') throw new Error('local reference expected')
    expect(files[config.reference.filePath]).toBe(file)

    const loaded = CostumeGen.load(sndConfig(config), sndFiles(files))
    expect(loaded.referenceImageSelection).toMatchObject({ type: 'local-image', file: { name: file.name } })
    const [saved] = loaded.export()
    expect(saved.reference).toEqual(config.reference)
    gen.dispose()
    loaded.dispose()
  })

  it('handles a missing restored task and creates a new task on regenerate', async () => {
    const { project, gen, genState } = setupCostumeGen({
      settings: { name: 'idle', description: 'Standing pose' }
    })
    const release = blockFirstTask(aigcMock, TaskType.GenerateCostume)
    const pending = genState.generate(gen).catch(() => {})
    let genState2: GenState | null = null
    const project2 = makeGameProject()
    try {
      await aigcMock.waitForTaskCount(1)
      await flushPromises()
      const [firstTaskId] = [...aigcMock.tasks.keys()]
      const [config, files] = gen.export()
      genState.dispose()

      injectTaskNotFound(aigcMock)
      const sprite2 = Sprite.create('TestSprite', '')
      project2.addSprite(sprite2)
      const loaded = loadCostumeGen(sprite2, sndConfig(config), sndFiles(files))
      genState2 = new GenState(project2)
      await vi.waitFor(() => expect(genState2!.getGenerateState(loaded).status).toBe('failed'))
      expect(genState2.getGenerateState(loaded).error?.userMessage?.zh).toBe('生成造型图片中断，请重试。')

      await genState2.generate(loaded)
      expect(aigcMock.cancelTask).not.toHaveBeenCalled()
      expect([...aigcMock.tasks.keys()]).toEqual([firstTaskId, expect.not.stringMatching(`^${firstTaskId}$`)])
      expect(genState2.getMedia(loaded)).not.toBeNull()
    } finally {
      release()
      genState.dispose()
      genState2?.dispose()
      project.dispose()
      project2.dispose()
      await pending
    }
  })
})
