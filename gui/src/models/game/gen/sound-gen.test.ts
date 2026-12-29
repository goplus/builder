import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from './aigc-mock' // Put before `@/apis/aigc` imports so the mock is registered first
import { SoundGenCategory } from '@/apis/aigc'
import { SoundCategory, SpeechTone, SpeechVoice } from '@/apis/common'
import { sndFiles } from '@/models/common/test'
import { GenState } from '@/components/editor/game/gen'
import { makeGameProject } from '../common/test'
import { GameProject } from '../project'
import {
  derivePromptBaseName,
  SoundGen,
  soundCandidateCount,
  type SoundSettingsState,
  type SpeechSettingsState
} from './sound-gen'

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
    const genState = new GenState(makeGameProject())
    const gen = new SoundGen()
    await genState.startGenerate(gen.sound, soundSettings)
    await vi.waitFor(() => expect(genState.getGenerateState(gen.sound).status).toBe('finished'))
    const files = genState.getGenerateState(gen.sound).result!
    expect(files).toHaveLength(soundCandidateCount)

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
    const genState = new GenState(makeGameProject())
    const gen = new SoundGen()
    await genState.startGenerate(gen.speech, speechSettings)
    await vi.waitFor(() => expect(genState.getGenerateState(gen.speech).status).toBe('finished'))

    const sound = await gen.speech.finish(
      gen.speech.getTitle('角色配音'),
      genState.getGenerateState(gen.speech).result!
    )
    expect(sound.name).toBe('出发吧')
    const { text, ...extraSettings } = speechSettings
    expect(sound.assetMetadata).toEqual({
      description: text,
      extraSettings: { category: SoundCategory.Speech, ...extraSettings }
    })
  })

  it('restores the results of both modes from project files', async () => {
    const project = makeGameProject()
    const gen = new SoundGen()
    project.addSoundGen(gen)
    const genState = new GenState(project)
    await genState.startGenerate(gen.sound, soundSettings)
    await genState.startGenerate(gen.speech, speechSettings)
    gen.setMode('speech')

    const loaded = new GameProject()
    await loaded.loadFiles(sndFiles(project.exportFiles()))
    const [loadedGen] = loaded.soundGens
    expect(loadedGen.id).toBe(gen.id)
    expect(loadedGen.mode).toBe('speech')

    const loadedState = new GenState(loaded)
    await vi.waitFor(() => {
      expect(loadedState.getGenerateState(loadedGen.sound).result).toHaveLength(soundCandidateCount)
      expect(loadedState.getGenerateState(loadedGen.speech).status).toBe('finished')
    })
  })
})
