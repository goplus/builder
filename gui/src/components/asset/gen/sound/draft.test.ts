import { describe, expect, it } from 'vitest'
import { SoundGenCategory } from '@/apis/aigc'
import { SoundGen } from '@/models/game/gen/sound-gen'
import { applyEnrichedSoundSettings, makeSoundDraft, updateSoundDraft } from './draft'

describe('sound draft', () => {
  it('drops the enriched name once the description is edited', () => {
    const draft = makeSoundDraft(new SoundGen().sound)
    applyEnrichedSoundSettings(draft, {
      name: '魔法跳跃',
      description: '清脆灵动的魔法跳跃音效',
      category: SoundGenCategory.Effect,
      duration: 2000
    })
    expect(draft).toEqual({
      name: '魔法跳跃',
      description: '清脆灵动的魔法跳跃音效',
      category: SoundGenCategory.Effect,
      duration: 2000,
      enriched: true
    })
    updateSoundDraft(draft, { description: '雷暴闪电声' })
    expect(draft).toMatchObject({ name: '', enriched: true })
  })

  it.each([
    { category: SoundGenCategory.Effect, duration: 3000, preset: 2000 },
    { category: SoundGenCategory.Music, duration: 26000, preset: 30000 }
  ])('snaps an enriched duration to the nearest preset ($duration)', ({ category, duration, preset }) => {
    const draft = makeSoundDraft(new SoundGen().sound)
    applyEnrichedSoundSettings(draft, { description: '森林', category, duration })
    expect(draft.duration).toBe(preset)
  })

  it('gives background music a default duration and keeps a chosen one', () => {
    const draft = makeSoundDraft(new SoundGen().sound)
    const enriched = { description: '欢快的森林背景乐', category: SoundGenCategory.Music }
    applyEnrichedSoundSettings(draft, enriched)
    expect(draft.duration).toBe(20000)
    updateSoundDraft(draft, { duration: 10000 })
    applyEnrichedSoundSettings(draft, enriched)
    expect(draft.duration).toBe(10000)
  })

  it('resets an unsupported duration when switching category', () => {
    const draft = makeSoundDraft(new SoundGen().sound)
    updateSoundDraft(draft, { category: SoundGenCategory.Music, duration: 20000 })
    updateSoundDraft(draft, { category: SoundGenCategory.Effect })
    expect(draft.duration).toBeNull()
  })
})
