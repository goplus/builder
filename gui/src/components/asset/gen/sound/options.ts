import type { LocaleMessage } from '@/utils/i18n'
import type { SpeechTone, SpeechVoice } from '@/apis/aigc'

export type SoundSelectOption<T> = {
  value: T
  label: LocaleMessage
}

export type SoundTypeValue = 'auto' | 'effect' | 'music'

export const DEFAULT_SOUND_TYPE: SoundTypeValue = 'auto'

export const SOUND_TYPE_OPTIONS: SoundSelectOption<SoundTypeValue>[] = [
  { value: 'auto', label: { zh: '自动', en: 'Auto' } },
  { value: 'effect', label: { zh: '音效', en: 'Sound Effect' } },
  { value: 'music', label: { zh: '背景音乐', en: 'Music' } }
]

/** Target sound duration in integer milliseconds, or `null` for automatic duration. */
export type SoundDurationValue = number | null

const AUTO_DURATION_OPTION: SoundSelectOption<SoundDurationValue> = {
  value: null,
  label: { zh: '自动', en: 'Auto' }
}

const DURATION_PRESETS_SECONDS_BY_TYPE: Record<SoundTypeValue, number[]> = {
  auto: [2, 5, 15, 30],
  effect: [2, 5, 10],
  music: [10, 20, 30]
}

export function getSoundDurationOptions(soundType: SoundTypeValue): SoundSelectOption<SoundDurationValue>[] {
  return [
    AUTO_DURATION_OPTION,
    ...DURATION_PRESETS_SECONDS_BY_TYPE[soundType].map((seconds) => ({
      value: seconds * 1000,
      label: { zh: `${seconds}s`, en: `${seconds}s` }
    }))
  ]
}

export type SpeechToneValue = 'auto' | SpeechTone

export const DEFAULT_SPEECH_TONE: SpeechToneValue = 'auto'

export const SPEECH_TONE_OPTIONS: SoundSelectOption<SpeechToneValue>[] = [
  { value: 'auto', label: { zh: '自动', en: 'Auto' } },
  { value: 'happy', label: { zh: '喜悦', en: 'Happy' } },
  { value: 'angry', label: { zh: '愤怒', en: 'Angry' } },
  { value: 'sad', label: { zh: '悲伤', en: 'Sad' } },
  { value: 'calm', label: { zh: '平静', en: 'Calm' } }
]

export const DEFAULT_SPEECH_SPEED = 1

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
    { value: 'deep-male', label: { zh: '磁性男声', en: 'Deep Male' } },
    { value: 'sunny-youth', label: { zh: '阳光青年', en: 'Sunny Youth' } },
    { value: 'crisp-youth', label: { zh: '清爽青年', en: 'Crisp Youth' } },
    { value: 'steady-uncle', label: { zh: '沉稳大叔', en: 'Steady Uncle' } }
  ],
  female: [
    { value: 'gentle-female', label: { zh: '温柔女声', en: 'Gentle Female' } },
    { value: 'lively-female', label: { zh: '活泼女声', en: 'Lively Female' } },
    { value: 'warm-female', label: { zh: '亲切女声', en: 'Warm Female' } },
    { value: 'sweet-girl', label: { zh: '甜美少女', en: 'Sweet Girl' } }
  ],
  child: [
    { value: 'playful-boy', label: { zh: '天真男童', en: 'Playful Boy' } },
    { value: 'sweet-child', label: { zh: '软糯女童', en: 'Sweet Child' } },
    { value: 'sunny-boy', label: { zh: '阳光男童', en: 'Sunny Boy' } },
    { value: 'lively-kid', label: { zh: '顽皮少年', en: 'Lively Kid' } }
  ]
}

export const DEFAULT_SPEECH_VOICE_ID: SpeechVoice = SPEECH_VOICES_BY_CATEGORY[DEFAULT_SPEECH_VOICE_CATEGORY][0].value

export function findSpeechVoiceActor(voiceId: SpeechVoice): SpeechVoiceActor {
  for (const cat of SPEECH_VOICE_CATEGORIES) {
    const found = SPEECH_VOICES_BY_CATEGORY[cat.value].find((item) => item.value === voiceId)
    if (found != null) return found
  }
  return SPEECH_VOICES_BY_CATEGORY[DEFAULT_SPEECH_VOICE_CATEGORY][0]
}
