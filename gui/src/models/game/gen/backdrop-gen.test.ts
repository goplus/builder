import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { Cancelled } from '@/utils/exception'
import { createTask, TaskType } from '@/apis/aigc'
import { ArtStyle, BackdropCategory, Perspective } from '@/apis/common'
import * as fileHelpers from '@/models/common/file'
import { mockFile, sndFiles } from '@/models/common/test'
import { GenState } from '@/components/editor/game/gen'
import { makeGameProject } from '../common/test'
import { GameProject } from '../project'
import { BackdropGen, type BackdropGenSubmitInput } from './backdrop-gen'
import { blockFirstTask, mockSaveFile } from './test-helpers'

const aigcMock = setupAigcMock()
// TODO: Consider replacing this spy by pre-filling file.meta.imgSize in test fixtures.
vi.spyOn(fileHelpers, 'getImageSize').mockReturnValue(Promise.resolve({ width: 100, height: 100 }))

const input: BackdropGenSubmitInput = {
  name: 'forest',
  settings: {
    category: BackdropCategory.Unspecified,
    description: 'Dark forest',
    artStyle: ArtStyle.FlatDesign,
    perspective: Perspective.AngledTopDown
  },
  referenceImage: null
}

function setup() {
  const project = makeGameProject()
  const genState = new GenState(project)
  const gen = new BackdropGen()
  /** Submits like the generation modal, which adds the generation to the stage once its task is created. */
  const submit = (updates?: Partial<BackdropGenSubmitInput>) =>
    genState.startGenerate(gen, { ...input, ...updates }, (commit) => {
      commit()
      if (gen.parent == null) project.stage.addBackdropGen(gen)
    })
  const untilStatus = (status: string) => vi.waitFor(() => expect(genState.getGenerateState(gen).status).toBe(status))
  return { project, genState, gen, submit, untilStatus }
}

describe('BackdropGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    mockSaveFile()
  })

  it('generates candidates and finishes one into a backdrop with its ID', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit()
    await untilStatus('finished')
    const images = genState.getGenerateState(gen).result!
    expect(images).toHaveLength(4)

    const backdrop = await gen.finish(images[2])
    expect(backdrop.id).toBe(gen.id)
    expect(backdrop.name).toBe('forest')
    const { description, ...extraSettings } = input.settings
    expect(backdrop.assetMetadata).toEqual({ description, extraSettings })
  })

  it('goes back to the previous candidates and selection after a failed regeneration', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit()
    await untilStatus('finished')
    genState.setSelectedCandidateIndex(gen, 1)
    const images = genState.getGenerateState(gen).result

    aigcMock.registerTaskHandler(TaskType.GenerateBackdrop, async function* () {
      throw new Error('upstream timeout')
    })
    await submit()
    await untilStatus('failed')
    expect(genState.getSelectedCandidateIndex(gen)).toBeNull()

    genState.previousVersion(gen)
    expect(genState.getGenerateState(gen).result).toBe(images)
    expect(genState.getSelectedCandidateIndex(gen)).toBe(1)
  })

  it('keeps starting an unsaved generation while other generations change', async () => {
    const { project, submit, untilStatus } = setup()
    const submitting = submit({ referenceImage: mockFile('reference.png') })
    project.stage.addBackdropGen(new BackdropGen({ name: 'desert' }))
    await submitting
    await untilStatus('finished')
    expect(project.stage.backdropGens.map((g) => g.name)).toEqual(['desert', 'forest'])
  })

  it('cancels a starting regeneration when undo recreates the generation', async () => {
    const { project, submit, untilStatus } = setup()
    await submit()
    await untilStatus('finished')
    vi.mocked(createTask).mockReturnValueOnce(new Promise(() => {}))
    const cancelled = expect(submit()).rejects.toThrow(Cancelled)
    await project.loadFiles(project.exportFiles())
    await cancelled
  })

  it('resumes a running generation loaded from project files', async () => {
    const { project, gen, submit } = setup()
    const release = blockFirstTask(aigcMock, TaskType.GenerateBackdrop)
    await submit({ name: 'a/b', referenceImage: mockFile('reference.png') })

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    const [loadedGen] = loaded.stage.backdropGens
    expect(loadedGen.id).toBe(gen.id)
    expect(loadedGen.name).toBe(gen.name)
    expect(loadedGen.currentVersion?.settings).toEqual(input.settings)
    expect(loadedGen.currentVersion?.referenceImage?.name).toBe('reference.png')

    const genState = new GenState(loaded)
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).status).toBe('running'))
    release()
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).status).toBe('finished'))
  })
})
