import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { TaskStatus, TaskType } from '@/apis/aigc'
import * as fileHelpers from '@/models/common/file'
import { FS } from '../../common/fs'
import { mockFile, sndConfig, sndFiles } from '../../common/test'
import { GenState } from '@/components/editor/game/editor-state/gen'
import { makeGameProject } from '../common/test'
import { Animation } from '../animation'
import { Costume } from '../costume'
import { Sprite } from '../sprite'
import { AnimationGen, type AnimationGenInits, getFramesDuration } from './animation-gen'
import { blockFirstTask, injectTaskNotFound, mockSaveFile } from './test-helpers'

const aigcMock = setupAigcMock()

function setupAnimationGen(inits?: AnimationGenInits, withDefaultCostume = true) {
  const project = makeGameProject()
  const sprite = Sprite.create('TestSprite', '')
  let defaultCostume: Costume | null = null
  if (withDefaultCostume) {
    defaultCostume = new Costume(new FS(), 'default', mockFile())
    sprite.addCostume(defaultCostume)
  }
  project.addSprite(sprite)
  const gen = new AnimationGen({
    referenceCostumeId: inits?.referenceImageSelection === undefined ? defaultCostume?.id : undefined,
    ...inits
  })
  sprite.addAnimationGen(gen)
  const genState = new GenState(project)
  return { project, sprite, defaultCostume, gen, genState }
}

function loadAnimationGen(sprite: Sprite, ...args: Parameters<typeof AnimationGen.load>) {
  const gen = AnimationGen.load(...args)
  sprite.addAnimationGen(gen)
  return gen
}

vi.spyOn(fileHelpers, 'getImageSize')

describe('AnimationGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    vi.mocked(fileHelpers.getImageSize).mockResolvedValue({ width: 512, height: 512 })
    mockSaveFile()
  })

  it('rejects an unsupported reference without replacing the selection', () => {
    const gen = new AnimationGen()
    gen.setReferenceImageSelection({ type: 'local-image', file: mockFile('reference.png') })
    const selection = gen.referenceImageSelection
    const file = mockFile('reference.svg')

    expect(() => gen.setReferenceImageSelection({ type: 'local-image', file })).toThrow(
      'unsupported reference image type'
    )
    expect(gen.referenceImageSelection).toBe(selection)
    gen.dispose()
  })

  it('encodes an animation name when using it as a directory', () => {
    const gen = new AnimationGen({
      settings: { name: 'a/b' },
      referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
    })

    const [, files] = gen.export('gen/assets/sprites/TestSprite')
    expect(Object.keys(files)).toContain('gen/assets/sprites/TestSprite/animations/a%2Fb/reference_image.png')
    gen.dispose()
  })

  it('isolates two identically named frame images from separate directories in the result', () => {
    const first = new Costume(new FS().cd('a'), 'first', mockFile('a.png'))
    const last = new Costume(new FS(), 'last', mockFile('b.png'))
    first.image.moveTo('../outside/frame.png')
    last.image.moveTo('frame.png')
    const animation = Animation.create('walk', [first, last])
    const gen = new AnimationGen({ settings: { name: 'walk' }, result: animation })
    const [config, files] = gen.export()
    expect(files).toEqual({
      'gen/assets/animations/walk/result/frame.png': first.img,
      'gen/assets/animations/walk/result/frame-2.png': last.img
    })
    const loaded = AnimationGen.load(config, files)
    expect(loaded.result?.costumes.map((frame) => frame.img)).toEqual([first.img, last.img])
    expect(first.image.path).toBe('../outside/frame.png')
    expect(last.image.path).toBe('frame.png')
    gen.dispose()
    loaded.dispose()
  })

  it('rebases a reversed legacy range onto the exported frame list', () => {
    const sprite = new Sprite(new FS(), 'Hero')
    const costumes = ['idle', 'first', 'last'].map((name) => new Costume(new FS(), name, mockFile('a.png')))
    for (const c of costumes) sprite.addCostume(c)
    const original = { from: 2, to: 1, fps: 8, extra: 'custom' }
    const animation = Animation.load('walk', original, costumes, { sounds: [] })
    sprite.addAnimation(animation)
    const gen = new AnimationGen({ settings: { name: 'walk' }, result: animation })
    const [config, files] = gen.export()
    expect(config.result?.animationConfig).toEqual({ ...original, from: 0, to: 1 })
    const loaded = AnimationGen.load(config, files)
    expect(loaded.result?.costumes.map((frame) => frame.name)).toEqual(['last', 'first'])
    expect(animation.buildConfig({ sounds: [] })).toEqual(original)
    gen.dispose()
    loaded.dispose()
  })

  it('should work well', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A walking animation' }
    })
    expect(gen.settings.description).toBe('A walking animation')
    expect(genState.getGenerateState(gen).status).toBe('initial')

    gen.setSettings({
      description: 'A running animation',
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.SideScrolling,
      loopMode: AnimationLoopMode.Loopable
    })
    expect(gen.settings.description).toBe('A running animation')

    await genState.generate(gen)
    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(genState.getMedia(gen)).not.toBeNull()

    gen.setFramesConfig({
      startTime: 0,
      duration: 1100,
      interval: 200
    })
    expect(gen.framesConfig).toEqual({
      startTime: 0,
      duration: 1100,
      interval: 200
    })

    const animation = await genState.finish(gen)
    expect(genState.getFinishState(gen).status).toBe('finished')
    expect(gen.result).toBe(animation)
    expect(animation.name).toBe('walk')
    expect(animation.costumes).toHaveLength(5)
    expect(animation.frameFps).toBe(5)
    expect(animation.duration).toBe(1)
    genState.dispose()
    project.dispose()
  })

  it.each([
    [0, 0],
    [50, 100]
  ])('extracts %ims as %ims of frames', (duration, expected) => {
    expect(getFramesDuration({ duration })).toBe(expected)
  })

  it('lasts as long as the frames extracted for it', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A walking animation' }
    })
    await genState.generate(gen)
    gen.setFramesConfig({ startTime: 0, duration: 4175, interval: 100 })

    const animation = await genState.finish(gen)

    expect(animation.duration).toBe(4.1)
    genState.dispose()
    project.dispose()
  })

  it('should validate animation name correctly', async () => {
    const {
      project,
      sprite,
      gen: gen1,
      genState
    } = setupAnimationGen({
      settings: { name: 'walk', description: 'First animation' }
    })
    await genState.generate(gen1)
    gen1.setFramesConfig({ startTime: 0, duration: 1000, interval: 200 })
    const animation1 = await genState.finish(gen1)
    sprite.addAnimation(animation1)

    const gen2 = new AnimationGen({
      settings: { name: 'jump', description: 'Second animation' },
      referenceCostumeId: sprite.costumes[0].id
    })
    sprite.addAnimationGen(gen2)
    expect(() => gen2.setName('walk')).toThrow()
    genState.dispose()
    project.dispose()
  })

  it('should handle errors and retry successfully', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })

    // First generate video attempt fails
    aigcMock.injectErrorOnce('subscribeTaskEvents', new Error('Task processing error'))
    await expect(genState.generate(gen)).rejects.toThrow('Task processing error')
    expect(genState.getGenerateState(gen).status).toBe('failed')

    // Retry generate video and succeed
    await genState.generate(gen)
    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(gen.versions).toHaveLength(1)
    genState.dispose()
    project.dispose()
  })

  it('should throw error when generating video without a reference image or costume', async () => {
    const { project, gen, genState } = setupAnimationGen(
      { settings: { name: 'walk', description: 'A test animation' } },
      false
    )

    await expect(genState.generate(gen)).rejects.toThrow('reference image or costume expected')
    genState.dispose()
    project.dispose()
  })

  it('should throw error when extracting frames without video', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })
    gen.setFramesConfig({ startTime: 0, duration: 1000, interval: 200 })

    await expect(genState.finish(gen)).rejects.toThrow('video not ready yet')
    genState.dispose()
    project.dispose()
  })

  it('should throw error when extracting frames without frames config', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })
    await genState.generate(gen)

    await expect(genState.finish(gen)).rejects.toThrow('frames config not set')
    genState.dispose()
    project.dispose()
  })

  it('should allow multiple video generations', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })

    await genState.generate(gen)
    const firstVideo = genState.getMedia(gen)
    expect(firstVideo).not.toBeNull()

    gen.setSettings({ artStyle: ArtStyle.FlatDesign })
    await genState.generate(gen)
    const secondVideo = genState.getMedia(gen)
    expect(secondVideo).not.toBeNull()
    expect(secondVideo).not.toBe(firstVideo)
    expect(gen.versions).toHaveLength(2)
    genState.dispose()
    project.dispose()
  })

  it('should track finish state correctly', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })

    expect(genState.getFinishState(gen).status).toBe('initial')
    expect(gen.result).toBeNull()

    await genState.generate(gen)
    gen.setFramesConfig({ startTime: 0, duration: 1000, interval: 200 })

    const animation = await genState.finish(gen)
    expect(genState.getFinishState(gen).status).toBe('finished')
    expect(gen.result).toBe(animation)

    // Reset finish state
    genState.resetFinishState(gen)
    expect(genState.getFinishState(gen).status).toBe('initial')
    expect(gen.result).toBeNull()

    // Regenerating video after finish must clear the stale finished animation
    await genState.finish(gen)
    expect(gen.result).not.toBeNull()
    await genState.generate(gen)
    expect(genState.getFinishState(gen).status).toBe('initial')
    expect(gen.result).toBeNull()
    genState.dispose()
    project.dispose()
  })

  it('rejects regenerating video while frame extraction is running', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })
    await genState.generate(gen)
    const originalVideo = genState.getMedia(gen)
    gen.setFramesConfig({ startTime: 0, duration: 1000, interval: 200 })

    let resumeExtract!: () => void
    const extractPaused = new Promise<void>((resolve) => {
      resumeExtract = resolve
    })
    aigcMock.registerTaskHandler(TaskType.ExtractVideoFrames, async function* (_task, _params, defaultHandler) {
      await extractPaused
      yield* defaultHandler()
    })

    const finishing = genState.finish(gen)
    await flushPromises()
    expect(genState.getFinishState(gen).status).toBe('running')

    await expect(genState.generate(gen)).rejects.toThrow('cannot regenerate video while extracting frames')
    expect(genState.getFinishState(gen).status).toBe('running')
    expect(genState.getMedia(gen)).toBe(originalVideo)

    resumeExtract()
    const animation = await finishing
    expect(genState.getFinishState(gen).status).toBe('finished')
    expect(gen.result).toBe(animation)
    genState.dispose()
    project.dispose()
  })

  it('should cancel running animation tasks', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'A test animation' }
    })
    const tasks = aigcMock.tasks

    const generatePromise = genState.generate(gen)
    await aigcMock.waitForTaskCount(1)
    await genState.cancel(gen)

    await expect(generatePromise).rejects.toThrow('cancelled')
    const lastRecord = Array.from(tasks.values()).at(-1)
    expect(lastRecord?.task.status).toBe(TaskStatus.Cancelled)
    genState.dispose()
    project.dispose()
  })

  it('should export and load correctly after generate finished but before finish', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'Generated video pre-extract animation' }
    })

    await genState.generate(gen)

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]

    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loadedGen = loadAnimationGen(sprite2, config, files)
    const genState2 = new GenState(project2)
    await flushPromises()

    expect(genState2.getGenerateState(loadedGen).status).toBe('finished')
    expect(typeof genState2.getMedia(loadedGen)?.arrayBuffer).toBe('function')
    expect(genState2.getMedia(loadedGen)?.meta.universalUrl).toBe(genState.getMedia(gen)?.meta.universalUrl)
    expect(genState2.getFinishState(loadedGen).status).toBe('initial')
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  it('should export and load correctly after finish completed', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'Extracted pre-finish animation' }
    })

    await genState.generate(gen)
    gen.setFramesConfig({ startTime: 0, duration: 1000, interval: 200 })
    await genState.finish(gen)

    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]

    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loadedGen = loadAnimationGen(sprite2, config, files)
    const genState2 = new GenState(project2)
    await flushPromises()

    expect(loadedGen.id).toBe(gen.id)
    expect(loadedGen.settings).toEqual(gen.settings)
    expect(genState2.getGenerateState(loadedGen).status).toBe('finished')
    expect(genState2.getFinishState(loadedGen).status).toBe('finished')
    expect(loadedGen.result).not.toBeNull()
    expect(loadedGen.result).not.toBe(gen.result)
    expect(loadedGen.result?.id).toBe(gen.result?.id)
    expect(loadedGen.result?.name).toBe(gen.result?.name)
    expect(loadedGen.result?.costumes.length).toBe(gen.result?.costumes.length)
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  it('should export and load running generate state correctly', async () => {
    const { project, gen, genState } = setupAnimationGen({
      settings: { name: 'walk', description: 'Running video animation' }
    })

    let resolveTask: (() => void) | null = null
    const taskPaused = new Promise<void>((r) => {
      resolveTask = r
    })

    aigcMock.registerTaskHandler(TaskType.GenerateAnimationVideo, async function* (_task, _params, defaultHandler) {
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
    const loadedGen = loadAnimationGen(sprite2, config, files)
    const genState2 = new GenState(project2)

    await flushPromises()
    expect(genState2.getGenerateState(loadedGen).status).toBe('running')

    resolveTask!()
    await generatePromise
    await flushPromises()

    expect(genState.getGenerateState(gen).status).toBe('finished')
    expect(genState2.getGenerateState(loadedGen).status).toBe('finished')
    expect(genState2.getMedia(loadedGen)?.meta.universalUrl).toBe(genState.getMedia(gen)?.meta.universalUrl)
    genState.dispose()
    genState2.dispose()
    project.dispose()
    project2.dispose()
  })

  it('uses a local image directly as the animation reference', async () => {
    const { project, sprite, defaultCostume, gen, genState } = setupAnimationGen({ settings: { name: 'walk' } })
    const localFile = mockFile('local_character.png')
    gen.setReferenceImageSelection({ type: 'local-image', file: localFile })
    gen.setReferenceCostume(defaultCostume!.id)
    gen.setReferenceImageSelection({ type: 'local-image', file: localFile })

    await genState.generate(gen)
    const [videoTask] = [...aigcMock.tasks.values()]
    expect(aigcMock.tasks.size).toBe(1)
    expect(videoTask.task.type).toBe(TaskType.GenerateAnimationVideo)
    expect(videoTask.params).toMatchObject({
      settings: { referenceFrameUrl: 'kodo://mock-bucket/local_character.png' }
    })

    const [rawConfig, rawFiles] = gen.export()
    const loaded = loadAnimationGen(sprite, sndConfig(rawConfig), sndFiles(rawFiles))
    expect(loaded.referenceImageSelection).toMatchObject({ type: 'local-image', file: { name: localFile.name } })
    expect(loaded.export()[0].versionsSerialized?.items[0]?.taskId).toBe(videoTask.task.id)
    genState.dispose()
    project.dispose()
  })

  it.each([
    [148, 148],
    [255, 512],
    [512, 255],
    [5761, 512],
    [512, 5761]
  ])('rejects a %i×%i reference before uploading or starting a video task', async (width, height) => {
    vi.mocked(fileHelpers.getImageSize).mockResolvedValue({ width, height })
    const saveFile = mockSaveFile()
    saveFile.mockClear()
    const { project, gen, genState } = setupAnimationGen(
      {
        settings: { name: 'walk' },
        referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
      },
      false
    )

    await expect(genState.generate(gen)).rejects.toThrow('256')
    expect(saveFile).not.toHaveBeenCalled()
    expect(aigcMock.tasks.size).toBe(0)
    expect(genState.getGenerateState(gen).status).toBe('failed')
    genState.dispose()
    project.dispose()
  })

  it.each([
    [256, 256],
    [5760, 256],
    [256, 5760]
  ])('accepts a %i×%i video reference at the dimension limits', async (width, height) => {
    vi.mocked(fileHelpers.getImageSize).mockResolvedValue({ width, height })
    const { project, gen, genState } = setupAnimationGen(
      {
        settings: { name: 'walk' },
        referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
      },
      false
    )

    await genState.generate(gen)
    expect(aigcMock.tasks.size).toBe(1)
    genState.dispose()
    project.dispose()
  })

  it('loads generated video when the reference file is missing', async () => {
    const { project, gen, genState } = setupAnimationGen(
      {
        settings: { name: 'walk' },
        referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
      },
      false
    )
    await genState.generate(gen)
    const [rawConfig, rawFiles] = gen.export()
    const [config, files] = [sndConfig(rawConfig), sndFiles(rawFiles)]
    if (config.reference?.type !== 'local-image') throw new Error('local reference expected')
    delete files[config.reference.filePath]
    const project2 = makeGameProject()
    const sprite2 = Sprite.create('TestSprite', '')
    project2.addSprite(sprite2)
    const loaded = loadAnimationGen(sprite2, config, files)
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

  it('exports and loads the reference file through the stored selection', () => {
    const file = mockFile('reference.png')
    const gen = new AnimationGen({
      settings: { name: 'reference-test' },
      referenceImageSelection: { type: 'local-image', file }
    })
    const [config, files] = gen.export()
    expect(config.reference).toEqual({ type: 'local-image', filePath: expect.any(String) })
    expect(config).not.toHaveProperty('referenceImagePath')
    if (config.reference?.type !== 'local-image') throw new Error('local reference expected')
    expect(files[config.reference.filePath]).toBe(file)

    const loaded = AnimationGen.load(sndConfig(config), sndFiles(files))
    expect(loaded.referenceImageSelection).toMatchObject({ type: 'local-image', file: { name: file.name } })
    const [saved] = loaded.export()
    expect(saved.reference).toEqual(config.reference)
    gen.dispose()
    loaded.dispose()
  })

  it.each(['cancel', 'dispose'] as const)(
    'aborts video upload and does not start frame extraction after %s during finish',
    async (action) => {
      const saveFile = mockSaveFile()
      const { project, gen, genState } = setupAnimationGen({
        settings: { name: 'walk' }
      })
      await genState.generate(gen)
      gen.setFramesConfig({ startTime: 0, duration: 1000, interval: 200 })

      const tasksBeforeFinish = aigcMock.tasks.size
      let resolveUpload!: (url: string) => void
      const upload = new Promise<string>((resolve) => {
        resolveUpload = resolve
      })
      saveFile.mockReturnValueOnce(upload)

      const pending = genState.finish(gen).catch((err) => err)
      await flushPromises()
      if (action === 'cancel') await genState.cancel(gen)
      else genState.dispose()

      expect(saveFile.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true)
      resolveUpload('kodo://mock-bucket/video.mp4')
      expect(await pending).toBeInstanceOf(Error)
      expect(aigcMock.tasks.size).toBe(tasksBeforeFinish)
      genState.dispose()
      project.dispose()
    }
  )

  it('handles a missing restored video task and creates a new task on regenerate', async () => {
    const { project, gen, genState } = setupAnimationGen(
      {
        settings: { name: 'walk', description: 'Walking cycle' },
        referenceImageSelection: { type: 'local-image', file: mockFile('reference.png') }
      },
      false
    )
    const release = blockFirstTask(aigcMock, TaskType.GenerateAnimationVideo)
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
      const loaded = loadAnimationGen(sprite2, sndConfig(config), sndFiles(files))
      genState2 = new GenState(project2)
      await vi.waitFor(() => expect(genState2!.getGenerateState(loaded).status).toBe('failed'))
      expect(genState2.getGenerateState(loaded).error?.userMessage?.zh).toBe('生成动画视频中断，请重试。')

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
