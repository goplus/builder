import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from './aigc-mock' // Put before `@/apis/aigc` imports so the mock is registered first
import { SoundGenCategory, TaskStatus, TaskType } from '@/apis/aigc'
import { SoundCategory, SpeechTone, SpeechVoice } from '@/apis/common'
import { sndFiles } from '@/models/common/test'
import { GenState } from '@/components/editor/game/gen'
import { History } from '@/components/editor/common/history'
import { makeGameProject } from '../common/test'
import { GameProject } from '../project'
import {
  derivePromptBaseName,
  SoundGen,
  soundCandidateCount,
  type SoundGenSubmitInput,
  type SoundSettingsState
} from './sound-gen'
import { blockFirstTask } from './test-helpers'

const aigcMock = setupAigcMock()

const soundInput: SoundGenSubmitInput = {
  mode: 'sound',
  settings: { name: '', description: '清脆金币音效', category: SoundGenCategory.Effect, duration: 2000 }
}
const speechInput: SoundGenSubmitInput = {
  mode: 'speech',
  settings: { text: '出发吧，去探险！', voice: SpeechVoice.DeepMale, speed: 1.25, tone: SpeechTone.Happy }
}

function setup() {
  const project = makeGameProject()
  const genState = new GenState(project)
  const history = new History(project)
  const gen = new SoundGen()
  /** Submits like the generation modal, which adds the generation to the project once its task is created. */
  const submit = (input: SoundGenSubmitInput) =>
    genState.startGenerate(gen, input, (commit) =>
      history.doAction({ name: { en: 'Generate sound', zh: '生成声音' } }, () => {
        commit()
        if (!project.soundGens.includes(gen)) project.addSoundGen(gen)
      })
    )
  const untilStatus = (status: string, target = gen) =>
    vi.waitFor(() => expect(genState.getGenerateState(target).status).toBe(status))
  return { project, genState, history, gen, submit, untilStatus }
}

describe('derivePromptBaseName', () => {
  it('takes the first clause and falls back to the default name', () => {
    expect(derivePromptBaseName('清脆的魔法跳跃声，带有星光回响', '声音')).toBe('清脆的魔法跳跃声')
    expect(derivePromptBaseName('  ', 'sound')).toBe('sound')
  })
})

describe('SoundGen', () => {
  beforeEach(() => {
    aigcMock.reset()
  })

  it('generates sound candidates and finishes one into a sound with its ID', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit(soundInput)
    await untilStatus('finished')
    const files = genState.getGenerateState(gen).result!
    expect(files).toHaveLength(soundCandidateCount)
    expect(files[0].meta.universalUrl).toBe('kodo://mock-bucket/sound-sound-1.mp3')
    expect([...aigcMock.tasks.values()][0].params).toEqual({
      settings: { description: '清脆金币音效', category: SoundGenCategory.Effect, duration: 2000 },
      n: soundCandidateCount
    })

    gen.setSoundIndex(1)
    const sound = await gen.finish('sound', gen.getTitle('sound', '声音'), files[1])
    expect(sound.id).toBe(gen.id)
    expect(sound.name).toBe('清脆金币音效')
    expect(sound.file).toBe(files[1])
    expect(sound.assetMetadata).toEqual({
      description: '清脆金币音效',
      extraSettings: { category: SoundCategory.Effect }
    })
  })

  it('generates a voiceover and finishes it into a sound', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit(speechInput)
    await untilStatus('finished')
    const settings = { category: SoundCategory.Speech, ...speechInput.settings }
    expect([...aigcMock.tasks.values()][0].params).toEqual({ settings })

    const [file] = genState.getGenerateState(gen).result!
    const sound = await gen.finish('speech', `${gen.getTitle('speech', '角色配音')} 磁性男声`, file)
    expect(sound.name).toBe('出发吧 磁性男声')
    const { text, ...extraSettings } = settings as typeof settings & { text: string }
    expect(sound.assetMetadata).toEqual({ description: text, extraSettings })
  })

  it.each([
    [SoundGenCategory.Music, { extraSettings: { category: SoundCategory.Music } }],
    [SoundGenCategory.Unspecified, {}]
  ])('records what a sound of category %s was generated from', async (category, expected) => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit({ mode: 'sound', settings: { ...soundInput.settings, category } as SoundSettingsState })
    await untilStatus('finished')
    const sound = await gen.finish('sound', 'sound', genState.getGenerateState(gen).result![0])
    expect(sound.assetMetadata).toEqual({ description: '清脆金币音效', ...expected })
  })

  it('keeps the results and failures of each mode apart', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit(soundInput)
    await untilStatus('finished')
    aigcMock.injectErrorOnce('createTask', new Error('quota exceeded'))
    await expect(submit(speechInput)).rejects.toThrow('quota exceeded')
    expect(genState.getSoundMode(gen)).toBe('speech')
    expect(genState.getGenerateState(gen).status).toBe('failed')
    expect(genState.canGoPreviousVersion(gen)).toBe(false)
    expect(genState.getGenerateState(gen, 'sound').result).toHaveLength(soundCandidateCount)
    expect(gen.mode).toBe('sound')

    await submit(speechInput)
    await untilStatus('finished')
    expect(genState.getGenerateState(gen).result).toHaveLength(1)
    expect(gen.getTitle('speech', '')).toBe('出发吧')
    genState.setSoundMode(gen, 'sound')
    expect(genState.getGenerateState(gen).result).toHaveLength(soundCandidateCount)
    expect(gen.getTitle('sound', '')).toBe('清脆金币音效')
    expect(gen.mode).toBe('speech')
  })

  it('keeps the viewed mode when undoing, unless that takes its submission away', async () => {
    const { project, genState, history, gen, submit, untilStatus } = setup()
    await submit(soundInput)
    await untilStatus('finished')
    await submit(speechInput)
    await untilStatus('finished')
    await history.doAction({ name: { en: 'Unrelated', zh: '无关操作' } }, () => project.addSoundGen(new SoundGen()))
    genState.setSoundMode(gen, 'sound')
    await history.undo()
    expect(project.soundGens).toHaveLength(1)
    expect(genState.getSoundMode(project.soundGens[0])).toBe('sound')

    genState.setSoundMode(project.soundGens[0], 'speech')
    await history.undo()
    expect(genState.getSoundMode(project.soundGens[0])).toBe('sound')
    expect(genState.getGenerateState(project.soundGens[0]).result).toHaveLength(soundCandidateCount)
    await history.redo()
    expect(genState.getSoundMode(project.soundGens[0])).toBe('speech')
  })

  it('goes back to the previous candidates and selection after a failed regeneration', async () => {
    const { genState, gen, submit, untilStatus } = setup()
    await submit(soundInput)
    await untilStatus('finished')
    gen.setSoundIndex(2)
    const files = genState.getGenerateState(gen).result
    aigcMock.registerTaskHandler(TaskType.GenerateSound, async function* () {
      throw new Error('transient network failure')
    })
    await submit(soundInput)
    await untilStatus('failed')
    genState.previousVersion(gen)
    expect(genState.getGenerateState(gen).result).toBe(files)
    expect(gen.soundVersions.current?.soundIndex).toBe(2)
  })

  it('restores generations in order from project files without changing them on completion', async () => {
    const { project, gen, submit } = setup()
    const release = blockFirstTask(aigcMock, TaskType.GenerateSpeech)
    project.addSoundGen(new SoundGen())
    await submit(speechInput)
    expect(project.soundGens[1]).toBe(gen)
    expect(Object.keys(project.exportGameFiles())).not.toContain('assets/sound-gens/index.json')

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    expect(loaded.soundGens.map((g) => g.id)).toEqual(project.soundGens.map((g) => g.id))
    const [, loadedGen] = loaded.soundGens
    expect(loadedGen.mode).toBe('speech')
    expect(loadedGen.speechVersions.current).toEqual(gen.speechVersions.current)

    const genState = new GenState(loaded)
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).status).toBe('running'))
    const files = loaded.exportFiles()
    release()
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).status).toBe('finished'))
    expect(loaded.exportFiles()).toBe(files)
  })

  it('keeps the results of both modes at hand after loading from project files', async () => {
    const { project, submit, untilStatus } = setup()
    await submit(soundInput)
    await untilStatus('finished')
    await submit(speechInput)
    await untilStatus('finished')

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    const [loadedGen] = loaded.soundGens
    expect(loadedGen.mode).toBe('speech')
    const genState = new GenState(loaded)
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen).result).toHaveLength(1))

    // Both tasks are tracked already, so switching shows the results at once.
    expect(genState.getGenerateState(loadedGen, 'sound').result).toHaveLength(soundCandidateCount)
  })

  it('undoes and redoes a submission as one step', async () => {
    const { project, history, submit, untilStatus } = setup()
    await submit(soundInput)
    await untilStatus('finished')
    await history.undo()
    expect(project.soundGens).toEqual([])
    await history.redo()
    await untilStatus('finished', project.soundGens[0])
    expect(aigcMock.tasks.size).toBe(1)
  })

  it.each([soundInput, speechInput])('cancels the backend task ($mode)', async (input) => {
    const { genState, gen, submit } = setup()
    const release = blockFirstTask(aigcMock, input.mode === 'sound' ? TaskType.GenerateSound : TaskType.GenerateSpeech)
    await submit(input)
    await genState.cancel(gen)
    release()
    expect([...aigcMock.tasks.values()][0].task.status).toBe(TaskStatus.Cancelled)
  })
})
