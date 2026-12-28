import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { TaskStatus, TaskType } from '@/apis/aigc'
import { ArtStyle, BackdropCategory, Perspective } from '@/apis/common'
import * as cloud from '@/models/common/cloud'
import * as fileHelpers from '@/models/common/file'
import { fromConfig } from '@/models/common/file'
import { mockFile, sndFiles } from '@/models/common/test'
import { GenState } from '@/components/editor/game/gen'
import { History } from '@/components/editor/common/history'
import { makeGameProject } from '../common/test'
import { GameProject } from '../project'
import { BackdropGen, type BackdropGenSubmitInput } from './backdrop-gen'
import { blockFirstTask, injectTaskNotFound, mockSaveFile } from './test-helpers'

const aigcMock = setupAigcMock()
// TODO: Consider replacing this spy by pre-filling file.meta.imgSize in test fixtures.
vi.spyOn(fileHelpers, 'getImageSize').mockReturnValue(Promise.resolve({ width: 100, height: 100 }))

function makeInput(description = 'Dark forest', name = 'forest'): BackdropGenSubmitInput {
  return {
    name,
    settings: {
      category: BackdropCategory.Unspecified,
      description,
      artStyle: ArtStyle.FlatDesign,
      perspective: Perspective.AngledTopDown
    },
    referenceImage: null
  }
}

function setup() {
  const project = makeGameProject()
  const genState = new GenState(project)
  const history = new History(project)
  const gen = new BackdropGen()
  /** Submits like the generation modal, which adds the generation to the stage once its task is created. */
  const submit = (input = makeInput()) =>
    genState.startGenerate(gen, input, (commit) =>
      history.doAction({ name: { en: 'Generate backdrop', zh: '生成背景' } }, () => {
        commit()
        if (!project.stage.backdropGens.includes(gen)) project.stage.addBackdropGen(gen)
      })
    )
  const untilStatus = (status: string, target = gen) =>
    vi.waitFor(() => expect(genState.getGenerateState(target).status).toBe(status))
  return { project, genState, history, gen, submit, untilStatus }
}

describe('BackdropGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    mockSaveFile()
  })

  it('generates candidates and finishes the selected one into a backdrop with its ID', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit()
    await untilStatus('finished')

    const images = genState.getGenerateState(gen).result!
    expect(images).toHaveLength(4)
    const [record] = [...aigcMock.tasks.values()]
    expect(record.params).toEqual({
      settings: { ...makeInput().settings, name: 'forest', referenceImageUrl: null },
      n: 4
    })

    gen.setImageIndex(2)
    const backdrop = await gen.finish(images[2])
    expect(backdrop.id).toBe(gen.id)
    expect(backdrop.name).toBe('forest')
    expect(backdrop.assetMetadata).toEqual({
      description: 'Dark forest',
      extraSettings: {
        category: BackdropCategory.Unspecified,
        artStyle: ArtStyle.FlatDesign,
        perspective: Perspective.AngledTopDown
      }
    })
  })

  it('keeps the project unchanged when the task cannot be created', async () => {
    const { project, genState, history, gen, submit } = setup()
    aigcMock.injectErrorOnce('createTask', new Error('quota exceeded'))
    await expect(submit()).rejects.toThrow('quota exceeded')

    expect(genState.getGenerateState(gen).status).toBe('failed')
    expect(project.stage.backdropGens).toEqual([])
    expect(history.getUndoAction()).toBeNull()

    await submit()
    expect(project.stage.backdropGens).toEqual([gen])
  })

  it('keeps an unsaved generation starting while other generations change', async () => {
    const { project, gen, submit, untilStatus } = setup()
    let finishUpload!: (url: string) => void
    vi.mocked(cloud.saveFile).mockReturnValueOnce(new Promise((resolve) => (finishUpload = resolve)))
    const submitting = submit({ ...makeInput(), referenceImage: mockFile('reference.png') })
    await flushPromises()

    project.stage.addBackdropGen(new BackdropGen({ name: 'desert' }))
    await flushPromises()
    finishUpload('kodo://mock-bucket/reference.png')
    await submitting
    await untilStatus('finished')
    expect(project.stage.backdropGens.map((g) => g.name)).toEqual(['desert', 'forest'])
    expect(gen.currentTaskId).not.toBeNull()
  })

  it('does not create a task when cancelled during reference upload', async () => {
    const { project, genState, gen, submit } = setup()
    let finishUpload!: (url: string) => void
    const saveFile = vi.mocked(cloud.saveFile).mockReturnValueOnce(new Promise((resolve) => (finishUpload = resolve)))
    const submitting = submit({ ...makeInput(), referenceImage: mockFile('reference.png') }).catch((e) => e)
    await flushPromises()
    await genState.cancel(gen)
    expect(saveFile.mock.calls[0][1]?.signal?.aborted).toBe(true)
    finishUpload('kodo://mock-bucket/reference.png')

    expect(await submitting).toBeInstanceOf(Error)
    expect(aigcMock.tasks.size).toBe(0)
    expect(project.stage.backdropGens).toEqual([])
  })

  it('goes back to the previous candidates and selection after a failed regeneration', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit()
    await untilStatus('finished')
    gen.setImageIndex(1)
    const images = genState.getGenerateState(gen).result
    expect(genState.canGoPreviousVersion(gen)).toBe(false)

    aigcMock.registerTaskHandler(TaskType.GenerateBackdrop, async function* () {
      throw new Error('upstream timeout')
    })
    await submit(makeInput('Snowy forest'))
    await untilStatus('failed')
    expect(gen.versions.current?.imageIndex).toBeNull()

    genState.previousVersion(gen)
    expect(genState.getGenerateState(gen).result).toBe(images)
    expect(gen.versions.current).toMatchObject({ settings: { description: 'Dark forest' }, imageIndex: 1 })
  })

  it('restores a running generation from project files without changing them on completion', async () => {
    const { project, gen, submit } = setup()
    const release = blockFirstTask(aigcMock, TaskType.GenerateBackdrop)
    await submit({ ...makeInput(), referenceImage: mockFile('reference.png') })

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    const [loadedGen] = loaded.stage.backdropGens
    expect(loadedGen.id).toBe(gen.id)
    expect(loadedGen.versions.current).toMatchObject({ settings: gen.versions.current!.settings, imageIndex: null })
    expect(loadedGen.versions.current?.referenceImage?.name).toBe('reference.png')

    const genState = new GenState(loaded)
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).status).toBe('running'))
    const files = loaded.exportFiles()
    release()
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).status).toBe('finished'))
    expect(loaded.exportFiles()).toBe(files)
  })

  it('undoes and redoes a submission as one step', async () => {
    const { project, genState, history, submit, untilStatus } = setup()
    await submit()
    await untilStatus('finished')
    await history.undo()
    expect(project.stage.backdropGens).toEqual([])
    await history.redo()
    const [restored] = project.stage.backdropGens
    expect(restored.name).toBe('forest')
    await untilStatus('finished', restored)
    expect(genState.getGenerateState(restored).result).toHaveLength(4)
    expect(aigcMock.tasks.size).toBe(1)
  })

  it('cancels the backend task', async () => {
    const { genState, gen, submit } = setup()
    const release = blockFirstTask(aigcMock, TaskType.GenerateBackdrop)
    await submit()
    await genState.cancel(gen)
    release()
    expect([...aigcMock.tasks.values()][0].task.status).toBe(TaskStatus.Cancelled)
  })

  it('reports a missing restored task as interrupted and regenerates with a new one', async () => {
    const { project, submit } = setup()
    await submit()
    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    injectTaskNotFound(aigcMock)
    const genState = new GenState(loaded)
    const [gen] = loaded.stage.backdropGens
    await vi.waitFor(() => expect(genState.getGenerateState(gen).status).toBe('failed'))
    expect(genState.getGenerateState(gen).error?.userMessage?.zh).toBe('生成背景图片中断，请重试。')

    await genState.startGenerate(gen, makeInput())
    await vi.waitFor(() => expect(genState.getGenerateState(gen).status).toBe('finished'))
    expect(gen.versionIndex).toBe(0)
  })

  it('keeps its name unique in the stage', async () => {
    const { project, gen, submit } = setup()
    project.stage.addBackdropGen(new BackdropGen({ name: 'forest' }))
    await submit()
    expect(gen.name).toBe('forest2')
    await submit(makeInput('Dark forest', gen.name))
    expect(gen.name).toBe('forest2')
    expect(() => gen.setName('forest')).toThrow()
  })

  it('encodes a backdrop name when using it as a directory', async () => {
    const files = sndFiles(new BackdropGen({ name: 'a/b' }).export())
    expect(Object.keys(files)).toEqual(['assets/backdrop-gens/a%2Fb/index.json'])
    const [loaded] = await BackdropGen.loadAll(files)
    expect(loaded.name).toBe('a/b')
  })

  it('loads a generation saved with its task and phases', async () => {
    const { name, settings } = makeInput()
    const [gen] = await BackdropGen.loadAll({
      'assets/backdrop-gens/forest/index.json': fromConfig('index.json', {
        id: 'legacy',
        settings: { ...settings, name, referenceImageUrl: null },
        referenceImagePath: 'gen/assets/backdrops/forest/reference_image.png',
        imageIndex: 1,
        enrichPhaseSerialized: { state: { status: 'initial' }, actionName: { en: '', zh: '' } },
        generateTaskSerialized: { type: TaskType.GenerateBackdrop, data: { id: 'task-1', status: 'completed' } },
        generatePhaseSerialized: { state: { status: 'finished', result: [] }, actionName: { en: '', zh: '' } }
      }),
      'gen/assets/backdrops/forest/reference_image.png': mockFile('reference.png')
    })
    expect(gen.id).toBe('legacy')
    expect(gen.name).toBe('forest')
    expect(gen.versions.current).toMatchObject({ taskId: 'task-1', settings, imageIndex: 1 })
    expect(gen.versions.current?.referenceImage?.name).toBe('reference.png')
  })
})
