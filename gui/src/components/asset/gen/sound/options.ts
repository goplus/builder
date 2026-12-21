import type { Lang, LocaleMessage } from '@/utils/i18n'
import { SoundGenCategory, SpeechTone, SpeechVoice } from '@/apis/aigc'
import { defaultSpeechSpeed, defaultSpeechVoice, soundDurationPresetsByCategory } from '@/models/game/gen/sound-gen'

export type SoundSelectOption<T> = {
  value: T
  label: LocaleMessage
}

export const SOUND_CATEGORY_OPTIONS: SoundSelectOption<SoundGenCategory>[] = [
  { value: SoundGenCategory.Unspecified, label: { zh: '自动', en: 'Auto' } },
  { value: SoundGenCategory.Effect, label: { zh: '音效', en: 'Sound Effect' } },
  { value: SoundGenCategory.Music, label: { zh: '背景音乐', en: 'Music' } }
]

/** Target sound duration in integer milliseconds, or `null` for automatic duration. */
export type SoundDurationValue = number | null

const AUTO_DURATION_OPTION: SoundSelectOption<SoundDurationValue> = {
  value: null,
  label: { zh: '自动', en: 'Auto' }
}

export function getSoundDurationOptions(category: SoundGenCategory): SoundSelectOption<SoundDurationValue>[] {
  return [
    AUTO_DURATION_OPTION,
    ...soundDurationPresetsByCategory[category].map((ms) => {
      const seconds = ms / 1000
      return {
        value: ms,
        label: { zh: `${seconds}s`, en: `${seconds}s` }
      }
    })
  ]
}

export type SpeechToneValue = SpeechTone | null

export const SPEECH_TONE_OPTIONS: SoundSelectOption<SpeechToneValue>[] = [
  { value: null, label: { zh: '自动', en: 'Auto' } },
  { value: SpeechTone.Happy, label: { zh: '喜悦', en: 'Happy' } },
  { value: SpeechTone.Angry, label: { zh: '愤怒', en: 'Angry' } },
  { value: SpeechTone.Sad, label: { zh: '悲伤', en: 'Sad' } },
  { value: SpeechTone.Calm, label: { zh: '平静', en: 'Calm' } }
]

export const DEFAULT_SPEECH_SPEED = defaultSpeechSpeed

export const SPEECH_SPEED_OPTIONS: SoundSelectOption<number>[] = [
  { value: 0.8, label: { zh: '0.8x 慢速', en: '0.8x Slow' } },
  { value: 1, label: { zh: '1.0x 正常', en: '1.0x Normal' } },
  { value: 1.25, label: { zh: '1.25x 较快', en: '1.25x Fast' } }
]

export type SpeechVoiceCategory = 'male' | 'female' | 'child'

export type SpeechVoiceActor = SoundSelectOption<SpeechVoice>

export const DEFAULT_SPEECH_VOICE_CATEGORY: SpeechVoiceCategory = 'female'

export const SPEECH_VOICE_CATEGORIES: SoundSelectOption<SpeechVoiceCategory>[] = [
  { value: 'female', label: { zh: '女声', en: 'Female' } },
  { value: 'male', label: { zh: '男声', en: 'Male' } },
  { value: 'child', label: { zh: '童声', en: 'Child' } }
]

export const SPEECH_VOICES_BY_CATEGORY: Record<SpeechVoiceCategory, SpeechVoiceActor[]> = {
  male: [
    { value: SpeechVoice.DeepMale, label: { zh: '磁性男声', en: 'Deep Male' } },
    { value: SpeechVoice.SunnyYouth, label: { zh: '阳光青年', en: 'Sunny Youth' } },
    { value: SpeechVoice.CrispYouth, label: { zh: '清爽青年', en: 'Crisp Youth' } },
    { value: SpeechVoice.SteadyUncle, label: { zh: '沉稳大叔', en: 'Steady Uncle' } }
  ],
  female: [
    { value: SpeechVoice.GentleFemale, label: { zh: '温柔女声', en: 'Gentle Female' } },
    { value: SpeechVoice.LivelyFemale, label: { zh: '活泼女声', en: 'Lively Female' } },
    { value: SpeechVoice.WarmFemale, label: { zh: '亲切女声', en: 'Warm Female' } },
    { value: SpeechVoice.SweetGirl, label: { zh: '甜美少女', en: 'Sweet Girl' } }
  ],
  child: [
    { value: SpeechVoice.PlayfulBoy, label: { zh: '天真男童', en: 'Playful Boy' } },
    { value: SpeechVoice.SweetChild, label: { zh: '软糯女童', en: 'Sweet Child' } },
    { value: SpeechVoice.SunnyBoy, label: { zh: '阳光男童', en: 'Sunny Boy' } },
    { value: SpeechVoice.LivelyKid, label: { zh: '顽皮少年', en: 'Lively Kid' } }
  ]
}

export const DEFAULT_SPEECH_VOICE_ID: SpeechVoice = defaultSpeechVoice

export function findSpeechVoiceActor(voiceId: SpeechVoice): SpeechVoiceActor {
  for (const cat of SPEECH_VOICE_CATEGORIES) {
    const found = SPEECH_VOICES_BY_CATEGORY[cat.value].find((item) => item.value === voiceId)
    if (found != null) return found
  }
  return SPEECH_VOICES_BY_CATEGORY[DEFAULT_SPEECH_VOICE_CATEGORY][0]
}

export function findSpeechVoiceCategory(voiceId: SpeechVoice): SpeechVoiceCategory {
  for (const cat of SPEECH_VOICE_CATEGORIES) {
    if (SPEECH_VOICES_BY_CATEGORY[cat.value].some((item) => item.value === voiceId)) return cat.value
  }
  return DEFAULT_SPEECH_VOICE_CATEGORY
}

export function getVoicePreviewUrl(voiceId: SpeechVoice, lang: Lang): string {
  return lang === 'zh'
    ? new URL(`./samples/zh/voice-${voiceId}.mp3`, import.meta.url).href
    : new URL(`./samples/en/voice-${voiceId}.mp3`, import.meta.url).href
}
