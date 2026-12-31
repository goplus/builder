import type { Lang, LocaleMessage } from '@/utils/i18n'
import { SpeechTone, SpeechVoice } from '@/apis/common'
import { SoundGenCategory } from '@/apis/aigc'
import {
  defaultSoundDurationByCategory,
  soundDurationPresetsByCategory,
  type SoundGenMode
} from '@/models/game/gen/sound-gen'

/** Titles for generations whose prompt gives none. */
export const DEFAULT_SOUND_TITLES: Record<SoundGenMode, LocaleMessage> = {
  sound: { zh: '声音', en: 'sound' },
  speech: { zh: '角色配音', en: 'voiceover' }
}

export type SoundSelectOption<T> = {
  value: T
  label: LocaleMessage
}

export const SOUND_CATEGORY_OPTIONS: SoundSelectOption<SoundGenCategory>[] = [
  { value: SoundGenCategory.Unspecified, label: { zh: '自动', en: 'Auto' } },
  { value: SoundGenCategory.Effect, label: { zh: '音效', en: 'Sound Effect' } },
  { value: SoundGenCategory.Music, label: { zh: '背景音乐', en: 'Music' } }
]

/** Durations are in milliseconds, `null` for automatic. */
const AUTO_DURATION_OPTION: SoundSelectOption<number | null> = {
  value: null,
  label: { zh: '自动', en: 'Auto' }
}

export function getSoundDurationOptions(category: SoundGenCategory): SoundSelectOption<number | null>[] {
  const presets = soundDurationPresetsByCategory[category].map((ms) => {
    const seconds = ms / 1000
    return {
      value: ms,
      label: { zh: `${seconds}s`, en: `${seconds}s` }
    }
  })
  return defaultSoundDurationByCategory[category] == null ? [AUTO_DURATION_OPTION, ...presets] : presets
}

export const SPEECH_TONE_OPTIONS: SoundSelectOption<SpeechTone | null>[] = [
  { value: null, label: { zh: '自动', en: 'Auto' } },
  { value: SpeechTone.Happy, label: { zh: '喜悦', en: 'Happy' } },
  { value: SpeechTone.Angry, label: { zh: '愤怒', en: 'Angry' } },
  { value: SpeechTone.Sad, label: { zh: '悲伤', en: 'Sad' } },
  { value: SpeechTone.Calm, label: { zh: '平静', en: 'Calm' } }
]

export const SPEECH_SPEED_OPTIONS: SoundSelectOption<number>[] = [
  { value: 0.8, label: { zh: '0.8x 慢速', en: '0.8x Slow' } },
  { value: 1, label: { zh: '1.0x 正常', en: '1.0x Normal' } },
  { value: 1.25, label: { zh: '1.25x 较快', en: '1.25x Fast' } }
]

export type SpeechVoiceCategory = 'male' | 'female' | 'child'

export const SPEECH_VOICE_CATEGORIES: SoundSelectOption<SpeechVoiceCategory>[] = [
  { value: 'female', label: { zh: '女声', en: 'Female' } },
  { value: 'male', label: { zh: '男声', en: 'Male' } },
  { value: 'child', label: { zh: '童声', en: 'Child' } }
]

export const SPEECH_VOICES: Array<SoundSelectOption<SpeechVoice> & { category: SpeechVoiceCategory }> = [
  { category: 'female', value: SpeechVoice.GentleFemale, label: { zh: '温柔女声', en: 'Gentle Female' } },
  { category: 'female', value: SpeechVoice.LivelyFemale, label: { zh: '活泼女声', en: 'Lively Female' } },
  { category: 'female', value: SpeechVoice.WarmFemale, label: { zh: '亲切女声', en: 'Warm Female' } },
  { category: 'female', value: SpeechVoice.SweetGirl, label: { zh: '甜美少女', en: 'Sweet Girl' } },
  { category: 'male', value: SpeechVoice.DeepMale, label: { zh: '磁性男声', en: 'Deep Male' } },
  { category: 'male', value: SpeechVoice.SunnyYouth, label: { zh: '阳光青年', en: 'Sunny Youth' } },
  { category: 'male', value: SpeechVoice.CrispYouth, label: { zh: '清爽青年', en: 'Crisp Youth' } },
  { category: 'male', value: SpeechVoice.SteadyUncle, label: { zh: '沉稳大叔', en: 'Steady Uncle' } },
  { category: 'child', value: SpeechVoice.PlayfulBoy, label: { zh: '顽皮男童', en: 'Playful Boy' } },
  { category: 'child', value: SpeechVoice.SweetChild, label: { zh: '软糯女童', en: 'Sweet Child' } },
  { category: 'child', value: SpeechVoice.SunnyBoy, label: { zh: '阳光男童', en: 'Sunny Boy' } },
  { category: 'child', value: SpeechVoice.LivelyKid, label: { zh: '活泼童声', en: 'Lively Kid' } }
]

export function findSpeechVoice(voice: SpeechVoice) {
  return SPEECH_VOICES.find((item) => item.value === voice)!
}

export function getVoicePreviewUrl(voiceId: SpeechVoice, lang: Lang): string {
  return lang === 'zh'
    ? new URL(`./samples/zh/voice-${voiceId}.mp3`, import.meta.url).href
    : new URL(`./samples/en/voice-${voiceId}.mp3`, import.meta.url).href
}
