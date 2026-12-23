import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { setupAigcMock } from './aigc-mock' // Put before `@/apis/aigc` imports so the mock is registered first
import { SoundGenCategory, SpeechTone, SpeechVoice, TaskStatus, TaskType } from '@/apis/aigc'
import { SoundCategory } from '@/apis/common'
import { makeGameProject } from '../common/test'
import { derivePromptBaseName, SoundGen, soundCandidateCount } from './sound-gen'
import { blockFirstTask } from './test-helpers'

const aigcMock = setupAigcMock()

describe('derivePromptBaseName', () => {
  it('takes the first clause and strips filesystem-unsafe characters', () => {
    expect(derivePromptBaseName('清脆的/魔法:跳跃声，带有星光回响', '声音')).toBe('清脆的魔法跳跃声')
    expect(derivePromptBaseName('  ', 'sound')).toBe('sound')
  })

  it('truncates long prompts on Unicode code point boundaries', () => {
    const prompt = '🎵'.repeat(20)
    const result = derivePromptBaseName(prompt, 'sound')
    expect(Array.from(result)).toHaveLength(18)
    expect(result).toBe('🎵'.repeat(18))
  })
})

describe('SoundGen', () => {
  beforeEach(() => {
    aigcMock.reset()
  })

  it('enriches sound settings and clears stale name on manual edit without re-locking generation', async () => {
    const project = makeGameProject()
    const gen = new SoundGen({ soundSettings: { description: '跳跃音效' } })

    vi.mocked(aigcMock.enrichSoundSettings).mockResolvedValueOnce({
      name: '魔法跳跃',
      description: '清脆灵动的魔法跳跃音效，带有轻微星光余音',
      category: SoundGenCategory.Effect,
      duration: 2000
    })

    await gen.enrichSound(project, 'zh')

    expect(gen.soundEnrichState.status).toBe('finished')
    expect(gen.soundSettings).toEqual({
      name: '魔法跳跃',
      description: '清脆灵动的魔法跳跃音效，带有轻微星光余音',
      category: SoundGenCategory.Effect,
      duration: 2000
    })

    // Editing the description clears stale enriched name, while keeping enriched status
    // finished so the user can submit their edited prompt without hitting an enrich loop.
    gen.setSoundSettings({ description: '雷暴闪电声' })
    expect(gen.soundEnrichState.status).toBe('finished')
    expect(gen.soundSettings.name).toBe('')
    gen.dispose()
  })

  it('snaps enriched durations to the nearest category preset', async () => {
    const project = makeGameProject()
    const gen = new SoundGen({ soundSettings: { description: '魔法跳跃' } })

    vi.mocked(aigcMock.enrichSoundSettings).mockResolvedValueOnce({
      name: '魔法跳跃',
      description: '清脆的魔法跳跃声',
      category: SoundGenCategory.Effect,
      duration: 3000
    })
    await gen.enrichSound(project, 'zh')
    expect(gen.soundSettings.duration).toBe(2000)

    vi.mocked(aigcMock.enrichSoundSettings).mockResolvedValueOnce({
      name: '森林配乐',
      description: '欢快的森林背景乐',
      category: SoundGenCategory.Music,
      duration: 26000
    })
    await gen.enrichSound(project, 'zh')
    expect(gen.soundSettings.duration).toBe(30000)

    gen.dispose()
  })

  it('gives background music a default duration and keeps a chosen one', async () => {
    const project = makeGameProject()
    const gen = new SoundGen({ soundSettings: { description: '森林配乐' } })
    const enriched = { name: '森林配乐', description: '欢快的森林背景乐', category: SoundGenCategory.Music }

    vi.mocked(aigcMock.enrichSoundSettings).mockResolvedValueOnce(enriched)
    await gen.enrichSound(project, 'zh')
    expect(gen.soundSettings.duration).toBe(20000)

    gen.setSoundSettings({ duration: 10000 })
    vi.mocked(aigcMock.enrichSoundSettings).mockResolvedValueOnce(enriched)
    await gen.enrichSound(project, 'zh')
    expect(gen.soundSettings.duration).toBe(10000)

    gen.dispose()
  })

  it('resets unsupported duration when switching category', () => {
    const gen = new SoundGen({
      soundSettings: { category: SoundGenCategory.Music, duration: 20000 }
    })

    gen.setSoundSettings({ category: SoundGenCategory.Effect })
    expect(gen.soundSettings.duration).toBeNull()
    gen.dispose()
  })

  it('generates 4 lazy sound files with universal URL metadata and finishes into a Sound', async () => {
    const gen = new SoundGen({
      soundSettings: {
        description: '清脆金币音效',
        category: SoundGenCategory.Effect,
        duration: 2000
      }
    })

    const files = await gen.genSounds()
    expect(files).toHaveLength(soundCandidateCount)
    expect(gen.soundGenState.status).toBe('finished')
    expect(gen.soundFiles).toHaveLength(soundCandidateCount)
    expect(gen.soundFiles[0].meta.universalUrl).toBe('kodo://mock-bucket/sound-sound-1.mp3')

    const [record] = [...aigcMock.tasks.values()]
    expect(record.task.type).toBe(TaskType.GenerateSound)
    expect(record.params).toEqual({
      settings: {
        description: '清脆金币音效',
        category: SoundGenCategory.Effect,
        duration: 2000
      },
      n: soundCandidateCount
    })

    gen.setSoundIndex(1)
    expect(gen.selectedFile).toBe(gen.soundFiles[1])

    const sound = await gen.finish(gen.getSoundTitle('声音'))
    expect(sound.name).toBe('清脆金币音效')
    expect(sound.file).toBe(gen.soundFiles[1])
    expect(sound.assetMetadata).toEqual({
      description: '清脆金币音效',
      extraSettings: { category: SoundCategory.Effect }
    })
    gen.dispose()
  })

  it('leaves phase failed on first generation error, but preserves previous candidates on regeneration error', async () => {
    const gen = new SoundGen({ soundSettings: { description: '魔法跳跃' } })

    aigcMock.registerTaskHandler(TaskType.GenerateSound, async function* () {
      throw new Error('upstream timeout')
    })
    await expect(gen.genSounds()).rejects.toThrow()
    expect(gen.soundGenState.status).toBe('failed')
    expect(gen.soundFiles).toEqual([])

    // Clear failing handler and generate valid candidates.
    aigcMock.reset()
    await gen.genSounds()
    const firstFiles = gen.soundFiles
    gen.setSoundIndex(2)
    expect(gen.soundSnapshot?.description).toBe('魔法跳跃')

    // Now fail a regeneration attempt and verify prior candidates and selection survive.
    gen.setSoundSettings({ description: '新的描述' })
    aigcMock.registerTaskHandler(TaskType.GenerateSound, async function* () {
      throw new Error('transient network failure')
    })
    await expect(gen.genSounds()).rejects.toThrow()
    expect(gen.soundGenState.status).toBe('finished')
    expect(gen.soundFiles).toBe(firstFiles)
    expect(gen.soundIndex).toBe(2)
    expect(gen.soundSnapshot?.description).toBe('魔法跳跃')
    gen.dispose()
  })

  it('generates speech voiceover, preserves previous track on regeneration error, and finishes cleanly', async () => {
    const gen = new SoundGen({
      mode: 'speech',
      speechSettings: {
        text: '出发吧，去探险！',
        voice: SpeechVoice.DeepMale,
        speed: 1.25,
        tone: SpeechTone.Happy
      }
    })

    const file = await gen.genSpeech()
    expect(file).not.toBeNull()
    expect(gen.speechGenState.status).toBe('finished')
    expect(file!.meta.universalUrl).toBe('kodo://mock-bucket/speech-deep-male.mp3')

    const [record] = [...aigcMock.tasks.values()]
    expect(record.task.type).toBe(TaskType.GenerateSpeech)
    expect(record.params).toEqual({
      settings: {
        category: 'speech',
        text: '出发吧，去探险！',
        voice: SpeechVoice.DeepMale,
        speed: 1.25,
        tone: SpeechTone.Happy
      }
    })

    // Regeneration failure keeps previous speech file intact.
    aigcMock.registerTaskHandler(TaskType.GenerateSpeech, async function* () {
      throw new Error('tts overloaded')
    })
    await expect(gen.genSpeech()).rejects.toThrow()
    expect(gen.speechGenState.status).toBe('finished')
    expect(gen.speechFile).toBe(file)

    expect(gen.speechSnapshot?.voice).toBe(SpeechVoice.DeepMale)
    const sound = await gen.finish(`${gen.getSpeechTitle('角色配音')} 磁性男声`)
    expect(sound.name).toBe('出发吧 磁性男声')
    expect(sound.file).toBe(file)
    expect(sound.assetMetadata).toEqual({ description: '出发吧，去探险！' })
    gen.dispose()
  })

  it('cancels the previous backend task when regenerating after a lost event stream', async () => {
    const gen = new SoundGen({ soundSettings: { description: '海浪声' }, speechSettings: { text: '出发吧' } })
    const cases = [
      { type: TaskType.GenerateSound, generate: () => gen.genSounds() },
      { type: TaskType.GenerateSpeech, generate: () => gen.genSpeech() }
    ]

    for (const { type, generate } of cases) {
      const unblock = blockFirstTask(aigcMock, type)
      aigcMock.injectErrorOnce('subscribeTaskEvents', new Error('network error'))
      await expect(generate()).rejects.toThrow('network error')
      await generate()

      const [first] = [...aigcMock.tasks.values()].filter((record) => record.task.type === type)
      expect(first.task.status).toBe(TaskStatus.Cancelled)
      unblock()
    }
    gen.dispose()
  })

  it('cancels in-flight tasks when cancel() is called', async () => {
    const gen = new SoundGen({ soundSettings: { description: '海浪声' } })
    const unblock = blockFirstTask(aigcMock, TaskType.GenerateSound)

    const pending = gen.genSounds().catch((err) => err)
    await aigcMock.waitForTaskCount(1)
    await flushPromises()

    await gen.cancel()
    unblock()
    await pending

    const [record] = [...aigcMock.tasks.values()]
    expect(record.task.status).toBe(TaskStatus.Cancelled)
    gen.dispose()
  })
})
