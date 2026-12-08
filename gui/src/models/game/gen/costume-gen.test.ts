import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ArtStyle, Perspective } from '@/apis/common'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { Facing, TaskStatus, TaskType } from '@/apis/aigc'
import * as fileHelpers from '@/models/common/file'
import { mockFile, sndConfig, sndFiles } from '@/models/common/test'
import { makeGameProject } from '../common/test'
import { Sprite } from '../sprite'
import { Costume } from '../costume'
import { createI18n } from '@/utils/i18n'
import { CostumeGen } from './costume-gen'
import { blockFirstTask, injectTaskNotFound, mockSaveFile } from './test-helpers'

const aigcMock = setupAigcMock()
const i18n = createI18n({ lang: 'en' })
// TODO: Consider replacing this spy by pre-filling file.meta.imgSize in test fixtures.
vi.spyOn(fileHelpers, 'getImageSize').mockReturnValue(Promise.resolve({ width: 100, height: 100 }))

describe('CostumeGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    mockSaveFile()
  })

  it('rejects an unsupported reference without replacing the selection', () => {
    const gen = new CostumeGen(i18n, Sprite.create('TestSprite', ''), makeGameProject())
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
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    const gen = new CostumeGen(i18n, sprite, project, {
      settings: { name: 'a/b' },
      image: mockFile('image.png')
    })

    const [, files] = gen.export('gen/assets/sprites/TestSprite')
    expect(Object.keys(files)).toContain('gen/assets/sprites/TestSprite/costumes/a%2Fb/image.png')
  })

  it('does not repeatedly encode a costume name across export/load cycles', () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    const basePath = 'gen/assets/sprites/TestSprite'
    let gen = new CostumeGen(i18n, sprite, project, {
      settings: { name: 'a/b' },
      image: mockFile('image.png')
    })

    for (let i = 0; i < 3; i++) {
      const [rawConfig, rawFiles] = gen.export(basePath)
      const files = sndFiles(rawFiles)
      expect(Object.keys(files)).toContain(`${basePath}/costumes/a%2Fb/image.png`)
      expect(Object.keys(files)).not.toContain(`${basePath}/costumes/a%252Fb/image.png`)

      gen = CostumeGen.load(i18n, sprite, project, sndConfig(rawConfig), files, basePath)
      expect(gen.name).toBe('a/b')
    }
  })

  it('should work well', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)

    // 1. Create CostumeGen with initial settings
    const gen = new CostumeGen(i18n, sprite, project, {
      settings: { description: 'A red cape costume' }
    })
    expect(gen.settings.description).toBe('A red cape costume')
    expect(gen.enrichState.status).toBe('initial')
    expect(gen.generateState.status).toBe('initial')

    // 2. User updates description
    gen.setSettings({ description: 'A blue cape costume' })
    expect(gen.settings.description).toBe('A blue cape costume')

    // 3. Enrich settings
    await gen.enrich()
    expect(gen.enrichState.status).toBe('finished')
    expect(gen.enrichState.result?.name).toBe('enriched-costume')
    expect(gen.settings.name).toBe('enriched-costume')

    // 4. User updates some settings
    gen.setSettings({
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.SideScrolling,
      facing: Facing.Right
    })

    // 5. Generate costume image
    await gen.generate()
    expect(gen.generateState.status).toBe('finished')
    expect(gen.image).not.toBeNull()

    // 6. Finish the costume generation
    const costume = await gen.finish()
    expect(costume.name).toBe('enriched-costume')
  })

  it('should handle errors and retry successfully', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'A test costume' } })

    // First enrich attempt fails
    aigcMock.injectErrorOnce('enrichCostumeSettings', new Error('Network error'))
    const enrichPromise = gen.enrich()
    await expect(enrichPromise).rejects.toThrow('Network error')
    expect(gen.enrichState.status).toBe('failed')

    // Retry enrich and succeed
    await gen.enrich()
    expect(gen.enrichState.status).toBe('finished')

    // First generate attempt fails
    aigcMock.injectErrorOnce('subscribeTaskEvents', new Error('Task processing error'))
    await expect(gen.generate()).rejects.toThrow('Task processing error')
    expect(gen.generateState.status).toBe('failed')

    // Retry generate and succeed
    await gen.generate()
    expect(gen.generateState.status).toBe('finished')
  })

  it('should validate costume name correctly', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)

    const gen1 = new CostumeGen(i18n, sprite, project, { settings: { description: 'First costume' } })
    await gen1.enrich()
    gen1.setSettings({ name: 'costume-1' })
    await gen1.generate()
    const costume1 = await gen1.finish()
    sprite.addCostume(costume1)

    // Create another gen with duplicate name should fail
    const gen2 = new CostumeGen(i18n, sprite, project, { settings: { description: 'Second costume' } })
    await gen2.enrich()
    expect(() => gen2.setName('costume-1')).toThrow()
  })

  it('should throw error when finishing without image', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'A test costume' } })

    await gen.enrich()

    // Try to finish without generating image
    await expect(gen.finish()).rejects.toThrow('Costume not generated yet')
  })

  it('should allow multiple enrichments', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'First description' } })

    await gen.enrich()
    expect(gen.enrichState.result?.description).toContain('First description')

    gen.setSettings({ description: 'Second description' })
    await gen.enrich()
    expect(gen.enrichState.result?.description).toContain('Second description')
  })

  it('should forward ui language to enrich api', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(createI18n({ lang: 'zh' }), sprite, project, {
      settings: { description: 'A test costume' }
    })

    await gen.enrich()
    expect(vi.mocked(aigcMock.enrichCostumeSettings).mock.calls.at(-1)?.[4]).toBe('zh')
  })

  it('should allow multiple generations', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'A test costume' } })

    await gen.enrich()

    await gen.generate()
    const firstImage = gen.image
    expect(firstImage).not.toBeNull()

    gen.setSettings({ artStyle: ArtStyle.FlatDesign })
    await gen.generate()
    const secondImage = gen.image
    expect(secondImage).not.toBeNull()
    expect(secondImage).not.toBe(firstImage)
  })

  it('should track finish state correctly', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'A test costume' } })

    expect(gen.finishState.status).toBe('initial')
    expect(gen.result).toBeUndefined()

    await gen.enrich()
    await gen.generate()

    const costume = await gen.finish()
    expect(gen.finishState.status).toBe('finished')
    expect(gen.result).toBe(costume)

    // Reset finish state
    gen.resetFinishState()
    expect(gen.finishState.status).toBe('initial')
    expect(gen.result).toBeUndefined()

    // Regenerating after finish must also clear the stale finished result
    const finishedFirst = await gen.finish()
    expect(gen.result).toBe(finishedFirst)
    gen.setSettings({ name: 'regenerated-costume' })
    await gen.generate()
    expect(gen.finishState.status).toBe('initial')
    expect(gen.result).toBeUndefined()
    const finishedSecond = await gen.finish()
    expect(finishedSecond).not.toBe(finishedFirst)
    expect(finishedSecond.name).toBe('regenerated-costume')
  })

  it('rejects regenerating while saving costume without corrupting finish state', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { name: 'cape', description: 'A test costume' } })
    await gen.generate()

    let finishCreate!: (costume: Costume) => void
    vi.spyOn(Costume, 'create').mockImplementationOnce(
      () =>
        new Promise<Costume>((resolve) => {
          finishCreate = resolve
        })
    )
    const saving = gen.finish()
    expect(gen.finishState.status).toBe('running')
    await expect(gen.generate()).rejects.toThrow('cannot regenerate costume while saving')
    expect(gen.finishState.status).toBe('running')
    expect(gen.image).not.toBeNull()

    const created = new Costume('cape', mockFile('cape.png'))
    vi.spyOn(created, 'autoFit').mockResolvedValue()
    finishCreate(created)
    await expect(saving).resolves.toBe(created)
    expect(gen.finishState.status).toBe('finished')
    expect(gen.result).toBe(created)
  })

  it('should cancel running costume generation', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'A test costume' } })
    const tasks = aigcMock.tasks

    const generatePromise = gen.generate()
    await aigcMock.waitForTaskCount(1)
    await gen.cancel()

    await expect(generatePromise).rejects.toThrow('cancelled')
    const lastRecord = Array.from(tasks.values()).at(-1)
    expect(lastRecord?.task.status).toBe(TaskStatus.Cancelled)
  })

  it('should export and load correctly while enrich is running', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'Enrich running costume' } })

    const enrichPromise = gen.enrich()
    expect(gen.enrichState.status).toBe('running')

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    const loadedGen = CostumeGen.load(i18n, sprite, project, config, files)

    // running phase is serialized as initial
    expect(loadedGen.enrichState.status).toBe('initial')
    expect(loadedGen.generateState.status).toBe('initial')
    expect(loadedGen.image).toBeNull()
    expect(loadedGen.finishState.status).toBe('initial')

    await enrichPromise
  })

  it('should export and load correctly after enrich finished but before generation', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, {
      settings: { description: 'Enrich finished pre-generate costume' }
    })

    await gen.enrich()
    expect(gen.enrichState.status).toBe('finished')
    expect(gen.generateState.status).toBe('initial')
    expect(gen.image).toBeNull()
    expect(gen.finishState.status).toBe('initial')

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    const loadedGen = CostumeGen.load(i18n, sprite, project, config, files)

    expect(loadedGen.enrichState.status).toBe('finished')
    expect(loadedGen.enrichState.result).toEqual(gen.enrichState.result)
    expect(loadedGen.generateState.status).toBe('initial')
    expect(loadedGen.image).toBeNull()
    expect(loadedGen.finishState.status).toBe('initial')
  })

  it('should export and load correctly after generate finished but before finish', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'Generated pre-finish costume' } })

    await gen.enrich()
    await gen.generate()

    expect(gen.generateState.status).toBe('finished')
    expect(gen.image).not.toBeNull()
    expect(gen.finishState.status).toBe('initial')

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    const loadedGen = CostumeGen.load(i18n, sprite, project, config, files)

    expect(loadedGen.enrichState.status).toBe('finished')
    expect(loadedGen.generateState.status).toBe('finished')
    expect(typeof loadedGen.image?.arrayBuffer).toBe('function')
    expect(loadedGen.image?.meta.universalUrl).toBe(gen.image?.meta.universalUrl)
    expect(loadedGen.finishState.status).toBe('initial')
    expect(loadedGen.result).toBeUndefined()
  })

  it('should export and load correctly', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'A test costume export/load' } })

    await gen.enrich()
    await gen.generate()
    await gen.finish()

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]

    const loadedGen = CostumeGen.load(i18n, sprite, project, config, files)

    expect(loadedGen.id).toBe(gen.id)
    expect(loadedGen.settings).toEqual(gen.settings)
    expect(loadedGen.enrichState.status).toBe('finished')
    expect(loadedGen.generateState.status).toBe('finished')
    expect(typeof loadedGen.image?.arrayBuffer).toBe('function')

    expect(loadedGen.finishState.status).toBe('finished')
    expect(loadedGen.result).not.toBeNull()
    expect(loadedGen.result).not.toBe(gen.result)
    expect(loadedGen.result?.id).toBe(gen.result?.id)
    expect(loadedGen.result?.name).toBe(gen.result?.name)
    expect(loadedGen.result?.bitmapResolution).toBe(gen.result?.bitmapResolution)
    expect(typeof loadedGen.result?.img.arrayBuffer).toBe('function')
    expect(loadedGen.result?.img.meta.universalUrl).toBe(gen.result?.img.meta.universalUrl)
  })

  it('should export and load running generate state correctly', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'Running test costume' } })

    let resolveTask: (() => void) | null = null
    const taskPaused = new Promise<void>((r) => {
      resolveTask = r
    })

    aigcMock.registerTaskHandler(TaskType.GenerateCostume, async function* (_task, _params, defaultHandler) {
      await taskPaused
      yield* defaultHandler()
    })

    const generatePromise = gen.generate()
    await flushPromises()
    expect(gen.generateState.status).toBe('running')

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    const loadedGen = CostumeGen.load(i18n, sprite, project, config, files)

    await flushPromises()
    expect(loadedGen.generateState.status).toBe('running')

    resolveTask!()
    await generatePromise
    await flushPromises()

    expect(gen.generateState.status).toBe('finished')
    expect(loadedGen.generateState.status).toBe('finished')
    expect(typeof loadedGen.image?.arrayBuffer).toBe('function')
    expect(loadedGen.image?.meta.universalUrl).toBe(gen.image?.meta.universalUrl)
  })

  describe.each(['local-image', 'costume'])('uploading a %s reference', (reference) => {
    it.each(['cancel', 'dispose', 'cancel-and-dispose'])('does not create a task after %s', async (action) => {
      let resolveUpload!: (url: string) => void
      const upload = new Promise<string>((resolve) => {
        resolveUpload = resolve
      })
      const saveFile = mockSaveFile().mockReturnValueOnce(upload)
      const sprite = Sprite.create('TestSprite', '')
      const costume = new Costume('default', mockFile('default.png'))
      sprite.addCostume(costume)
      const gen = new CostumeGen(i18n, sprite, makeGameProject())
      if (reference === 'local-image')
        gen.setReferenceImageSelection({ type: 'local-image', file: mockFile('reference.png') })
      else gen.setReferenceCostume(costume.id)
      const pending = gen.generate().catch((error) => error)
      await flushPromises()

      if (action !== 'dispose') await gen.cancel()
      if (action !== 'cancel') gen.dispose()
      expect(saveFile.mock.calls[0][1]?.signal?.aborted).toBe(true)
      resolveUpload('kodo://mock-bucket/reference.png')
      expect(await pending).toBeInstanceOf(Error)
      expect(aigcMock.tasks.size).toBe(0)
      expect(gen.image).toBeNull()
      if (action === 'cancel') {
        await gen.generate()
        expect(gen.generateState.status).toBe('finished')
        expect(aigcMock.tasks.size).toBe(1)
      }
      gen.dispose()
    })
  })

  it('loads generated costume when the reference file is missing', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    const gen = new CostumeGen(i18n, sprite, project, {
      settings: { name: 'idle' },
      referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
    })
    await gen.generate()
    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    if (config.reference?.type !== 'local-image') throw new Error('local reference expected')
    delete files[config.reference.filePath]
    const loaded = CostumeGen.load(i18n, sprite, project, config, files)
    expect(loaded.referenceImageSelection).toBeNull()
    expect(loaded.image?.meta.universalUrl).toBe(gen.image?.meta.universalUrl)
    expect(loaded.export()[0].generateTaskSerialized).toEqual(config.generateTaskSerialized)
    gen.dispose()
    loaded.dispose()
  })

  it('persists only the selected reference image', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    const defaultCostume = new Costume('default', mockFile('default.png'))
    sprite.addCostume(defaultCostume)
    project.addSprite(sprite)
    const gen = new CostumeGen(i18n, sprite, project, { settings: { description: 'Local ref costume' } })

    const localFile = mockFile('local_character.png')
    gen.setReferenceImageSelection({ type: 'local-image', file: localFile })
    await gen.generate()
    const [localReferenceTask] = [...aigcMock.tasks.values()]
    expect(localReferenceTask.params).toMatchObject({
      settings: { referenceImageUrl: 'kodo://mock-bucket/local_character.png' }
    })

    gen.setReferenceCostume(defaultCostume.id)
    expect(gen.referenceCostume).toBe(defaultCostume)
    const [config, files] = gen.export()
    expect(config.reference).toEqual({ type: 'costume', costumeId: defaultCostume.id })
    expect(Object.keys(files)).not.toContainEqual(expect.stringContaining('reference_image'))

    gen.setReferenceImageSelection(null)
    await gen.generate()
    const taskRecords = [...aigcMock.tasks.values()]
    expect(taskRecords[taskRecords.length - 1].params).toMatchObject({ settings: { referenceImageUrl: null } })

    const [finalConfig, finalFiles] = gen.export()
    const loadedGen = CostumeGen.load(i18n, sprite, project, sndConfig(finalConfig), sndFiles(finalFiles))
    expect(loadedGen.referenceImageSelection).toBeNull()

    loadedGen.setReferenceImageSelection({ type: 'local-image', file: localFile })
    loadedGen.setReferenceImageSelection(null)
    expect(loadedGen.referenceImageSelection).toBeNull()
  })
  it('exports and loads the reference file through the stored selection', () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    const file = mockFile('reference.png')
    const gen = new CostumeGen(i18n, sprite, project, {
      settings: { name: 'reference-test' },
      referenceImageSelection: { type: 'local-image', file }
    })
    const [config, files] = gen.export()
    expect(config.reference).toEqual({ type: 'local-image', filePath: expect.any(String) })
    expect(config).not.toHaveProperty('referenceImagePath')
    if (config.reference?.type !== 'local-image') throw new Error('local reference expected')
    expect(files[config.reference.filePath]).toBe(file)

    const loaded = CostumeGen.load(i18n, sprite, project, sndConfig(config), sndFiles(files))
    expect(loaded.referenceImageSelection).toMatchObject({ type: 'local-image', file: { name: file.name } })
    const [saved] = loaded.export()
    expect(saved.reference).toEqual(config.reference)
    gen.dispose()
    loaded.dispose()
    project.dispose()
  })

  it('handles a missing restored task and creates a new task on regenerate', async () => {
    const project = makeGameProject()
    const sprite = Sprite.create('TestSprite', '')
    const gen = new CostumeGen(i18n, sprite, project, { settings: { name: 'idle', description: 'Standing pose' } })
    const release = blockFirstTask(aigcMock, TaskType.GenerateCostume)
    const pending = gen.generate().catch(() => {})
    let loaded: CostumeGen | null = null
    try {
      await aigcMock.waitForTaskCount(1)
      await flushPromises()
      const [firstTaskId] = [...aigcMock.tasks.keys()]
      const [config, files] = gen.export()
      gen.dispose()

      injectTaskNotFound(aigcMock)
      loaded = CostumeGen.load(i18n, sprite, project, sndConfig(config), sndFiles(files))
      await vi.waitFor(() => expect(loaded!.generateState.status).toBe('failed'))
      expect(loaded.generateState.error?.userMessage?.zh).toBe('生成造型图片中断，请重试。')

      await loaded.generate()
      expect(aigcMock.cancelTask).not.toHaveBeenCalled()
      expect([...aigcMock.tasks.keys()]).toEqual([firstTaskId, expect.not.stringMatching(`^${firstTaskId}$`)])
      expect(loaded.image).not.toBeNull()
    } finally {
      release()
      gen.dispose()
      loaded?.dispose()
      project.dispose()
      await pending
    }
  })
})
