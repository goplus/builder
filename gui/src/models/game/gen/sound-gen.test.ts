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
  type SoundMusicGen,
  type SoundSettingsState,
  type SpeechGen,
  type SpeechSettingsState
} from './sound-gen'
import { blockFirstTask } from './test-helpers'

const aigcMock = setupAigcMock()

const soundSettings: SoundSettingsState = {
  name: '',
  description: '清脆金币音效',
  category: SoundGenCategory.Effect,
  duration: 2000
}
const speechSettings: SpeechSettingsState = {
  text: '出发吧，去探险！',
  voice: SpeechVoice.DeepMale,
  speed: 1.25,
  tone: SpeechTone.Happy
}

function setup() {
  const project = makeGameProject()
  const genState = new GenState(project)
  const history = new History(project)
  const gen = new SoundGen()
  const runCommit = (commit: () => void) =>
    history.doAction({ name: { en: 'Generate sound', zh: '生成声音' } }, () => {
      commit()
      if (!project.soundGens.includes(gen)) project.addSoundGen(gen)
    })
  /** Submits like the generation modal, which adds the generation to the project once its task is created. */
  const submitSound = (settings = soundSettings) => genState.startGenerate(gen.sound, settings, runCommit)
  const submitSpeech = (settings = speechSettings) => genState.startGenerate(gen.speech, settings, runCommit)
  const untilStatus = (status: string, target: SoundMusicGen | SpeechGen) =>
    vi.waitFor(() => expect(genState.getGenerateState(target).status).toBe(status))
  return { project, genState, history, gen, submitSound, submitSpeech, untilStatus }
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
    const { genState, gen, submitSound, untilStatus } = setup()
    await submitSound()
    await untilStatus('finished', gen.sound)
    const files = genState.getGenerateState(gen.sound).result!
    expect(files).toHaveLength(soundCandidateCount)
    expect(files[0].meta.universalUrl).toBe('kodo://mock-bucket/sound-sound-1.mp3')
    expect([...aigcMock.tasks.values()][0].params).toEqual({
      settings: { description: '清脆金币音效', category: SoundGenCategory.Effect, duration: 2000 },
      n: soundCandidateCount
    })

    gen.sound.setSoundIndex(1)
    const sound = await gen.sound.finish(gen.sound.getTitle('声音'), files[1])
    expect(sound.id).toBe(gen.id)
    expect(sound.name).toBe('清脆金币音效')
    expect(sound.file).toBe(files[1])
    expect(sound.assetMetadata).toEqual({
      description: '清脆金币音效',
      extraSettings: { category: SoundCategory.Effect }
    })
  })

  it('generates a voiceover and finishes it into a sound', async () => {
    const { genState, gen, submitSpeech, untilStatus } = setup()
    await submitSpeech()
    await untilStatus('finished', gen.speech)
    const settings = { category: SoundCategory.Speech, ...speechSettings }
    expect([...aigcMock.tasks.values()][0].params).toEqual({ settings })

    const file = genState.getGenerateState(gen.speech).result!
    const sound = await gen.speech.finish(`${gen.speech.getTitle('角色配音')} 磁性男声`, file)
    expect(sound.name).toBe('出发吧 磁性男声')
    const { text, ...extraSettings } = settings
    expect(sound.assetMetadata).toEqual({ description: text, extraSettings })
  })

  it.each([
    [SoundGenCategory.Music, { extraSettings: { category: SoundCategory.Music } }],
    [SoundGenCategory.Unspecified, {}]
  ])('records what a sound of category %s was generated from', async (category, expected) => {
    const { genState, gen, submitSound, untilStatus } = setup()
    await submitSound({ ...soundSettings, category })
    await untilStatus('finished', gen.sound)
    const sound = await gen.sound.finish('sound', genState.getGenerateState(gen.sound).result![0])
    expect(sound.assetMetadata).toEqual({ description: '清脆金币音效', ...expected })
  })

  it('keeps the results and failures of each mode apart', async () => {
    const { genState, gen, submitSound, submitSpeech, untilStatus } = setup()
    await submitSound()
    await untilStatus('finished', gen.sound)
    aigcMock.injectErrorOnce('createTask', new Error('quota exceeded'))
    await expect(submitSpeech()).rejects.toThrow('quota exceeded')
    expect(genState.getSoundMode(gen)).toBe('speech')
    expect(genState.getGenerateState(gen.speech).status).toBe('failed')
    expect(genState.canGoPreviousVersion(gen.speech)).toBe(false)
    expect(genState.getGenerateState(gen.sound).result).toHaveLength(soundCandidateCount)
    expect(gen.mode).toBe('sound')

    await submitSound()
    await untilStatus('finished', gen.sound)
    expect(genState.getGenerateState(gen.speech).status).toBe('failed')

    await submitSpeech()
    await untilStatus('finished', gen.speech)
    expect(genState.getGenerateState(gen.speech).result).toBeDefined()
    expect(gen.speech.getTitle('')).toBe('出发吧')
    genState.setSoundMode(gen, 'sound')
    expect(genState.getGenerateState(gen.sound).result).toHaveLength(soundCandidateCount)
    expect(gen.sound.getTitle('')).toBe('清脆金币音效')
    expect(gen.mode).toBe('speech')
  })

  it('keeps the viewed mode when undoing, unless that takes its submission away', async () => {
    const { project, genState, history, gen, submitSound, submitSpeech, untilStatus } = setup()
    await submitSound()
    await untilStatus('finished', gen.sound)
    await submitSpeech()
    await untilStatus('finished', gen.speech)
    await history.doAction({ name: { en: 'Unrelated', zh: '无关操作' } }, () => project.addSoundGen(new SoundGen()))
    genState.setSoundMode(gen, 'sound')
    await history.undo()
    expect(project.soundGens).toHaveLength(1)
    expect(genState.getSoundMode(project.soundGens[0])).toBe('sound')

    genState.setSoundMode(project.soundGens[0], 'speech')
    await history.undo()
    expect(genState.getSoundMode(project.soundGens[0])).toBe('sound')
    expect(genState.getGenerateState(project.soundGens[0].sound).result).toHaveLength(soundCandidateCount)
    await history.redo()
    expect(genState.getSoundMode(project.soundGens[0])).toBe('speech')
    expect(genState.getGenerateState(project.soundGens[0].speech).result).toBeDefined()
  })

  it('restores generations in order from project files without changing them on completion', async () => {
    const { project, gen, submitSpeech } = setup()
    const release = blockFirstTask(aigcMock, TaskType.GenerateSpeech)
    project.addSoundGen(new SoundGen())
    await submitSpeech()
    expect(project.soundGens[1]).toBe(gen)
    expect(Object.keys(project.exportGameFiles())).not.toContain('assets/sound-gens/index.json')

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    expect(loaded.soundGens.map((g) => g.id)).toEqual(project.soundGens.map((g) => g.id))
    const [, loadedGen] = loaded.soundGens
    expect(loadedGen.mode).toBe('speech')
    expect(loadedGen.speech.versions.current).toEqual(gen.speech.versions.current)

    const genState = new GenState(loaded)
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen.speech).status).toBe('running'))
    const files = loaded.exportFiles()
    release()
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen.speech).status).toBe('finished'))
    expect(loaded.exportFiles()).toBe(files)
  })

  it('keeps the results of both modes at hand after loading from project files', async () => {
    const { project, gen, submitSound, submitSpeech, untilStatus } = setup()
    await submitSound()
    await untilStatus('finished', gen.sound)
    await submitSpeech()
    await untilStatus('finished', gen.speech)

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    const [loadedGen] = loaded.soundGens
    expect(loadedGen.mode).toBe('speech')
    const genState = new GenState(loaded)
    await vi.waitFor(() => expect(genState.getGenerateState(loadedGen.speech).status).toBe('finished'))

    // Both tasks are tracked already, so switching shows the results at once.
    expect(genState.getGenerateState(loadedGen.sound).result).toHaveLength(soundCandidateCount)
  })

  it.each(['sound', 'speech'] as const)('cancels the backend task (%s)', async (mode) => {
    const { genState, gen, submitSound, submitSpeech } = setup()
    const release = blockFirstTask(aigcMock, mode === 'sound' ? TaskType.GenerateSound : TaskType.GenerateSpeech)
    if (mode === 'sound') await submitSound()
    else await submitSpeech()
    await genState.cancelSoundGen(gen)
    release()
    expect([...aigcMock.tasks.values()][0].task.status).toBe(TaskStatus.Cancelled)
  })
})
