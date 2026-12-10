import type { SpeechTone } from '@/apis/aigc'
import type { SpeechVoiceCategory } from './SpeechVoiceSelector.vue'

export type SpeechIntentSuggestion = {
  /** Cleaned spoken script extracted from the input. */
  script: string
  /** Optional voice category inferred from speaker cues in the input. */
  voiceCategory: SpeechVoiceCategory | null
  /** Optional speech tone inferred from emotion cues in the input. */
  tone: SpeechTone | null
}

const NON_SPEECH_AUDIO_RE =
  /(?:背景音乐|背景乐|配乐|纯音乐|音乐|音效|环境音|环境声|白噪音|铃声|bgm|soundtrack|sound\s*effect|sfx|ambient|ambience|instrumental)/i

const QUOTED_LINE_RE = /[“「『"]([^”」』"\n]{2,180})[”」』"]/

const SPEAKER_COLON_RE =
  /^([^：:\n]{0,28}?(?:配音|旁白|台词|人声朗读|语音合成|朗读|念出|念一句|念|读出|读一句|说道|说|喊道|喊|问|答|voiceover|vo|narration|narrator|dialogue|line|tts|says?|speaks?|shouts?))\s*[：:]\s*(.+)$/i

const EXPLICIT_SPEECH_CUE_RE =
  /(?:角色配音|人声配音|语音合成|人声朗读|帮我配音|配一段音|配个音|念出来|读出来|来一段旁白|配音|旁白|台词|voiceover|text\s*to\s*speech|spoken\s*line|character\s*voice|narrator)/i

const LEADING_SPEECH_WRAPPER_RE =
  /^(?:帮我|请|给我)?(?:生成一段?|做一段?)?(?:角色配音|人声配音|语音合成|人声朗读|配音|旁白|台词|念出来|念一句|读出来|voiceover|narration|dialogue|text\s*to\s*speech)[：:，,\s]*/i

function stripOuterQuotes(text: string): string {
  return text
    .trim()
    .replace(/^[“「『"']+|[”」』"']+$/g, '')
    .trim()
}

function inferVoiceCategoryFromCues(text: string): SpeechVoiceCategory | null {
  if (
    /(?:小女孩|女童|小妹妹|萌娃|小男孩|男童|小弟弟|童声|小朋友|小孩|儿童|孩子|宝宝|little\s*girl|little\s*boy|child|kid)/i.test(
      text
    )
  ) {
    return 'child'
  }
  if (/(?:大叔|老爷爷|爷爷|男声|男生|男子|男人|青年|哥哥|勇士|骑士|male|man|uncle|knight|hero)/i.test(text)) {
    return 'male'
  }
  if (/(?:少女|女声|女生|女子|女人|姐姐|妈妈|女孩|female|woman|princess|narrator)/i.test(text)) {
    return 'female'
  }
  return null
}

function inferToneFromCues(text: string): SpeechTone | null {
  if (/(?:开心|高兴|喜悦|欢快|兴奋|激动|笑着|愉快|happy|cheerful|excited|joy)/i.test(text)) {
    return 'happy'
  }
  if (/(?:生气|愤怒|暴怒|发火|大吼|怒吼|严厉|angry|furious|mad|shouting)/i.test(text)) {
    return 'angry'
  }
  if (/(?:悲伤|难过|伤心|哭泣|失落|委屈|低落|sad|crying|upset|sorrow)/i.test(text)) {
    return 'sad'
  }
  if (/(?:平静|温和|冷静|淡定|轻声|舒缓|calm|gentle|peaceful|softly)/i.test(text)) {
    return 'calm'
  }
  return null
}

/**
 * Detects whether a prompt typed in Sound & Music mode looks like spoken character dialogue
 * or voiceover so the UI can offer a one-click switch to Voiceover mode.
 */
export function detectSpeechIntent(rawInput: string): SpeechIntentSuggestion | null {
  const trimmed = rawInput.trim()
  if (trimmed.length < 2) return null

  const quotedMatch = QUOTED_LINE_RE.exec(trimmed)
  if (quotedMatch != null) {
    const outer = trimmed.replace(quotedMatch[0], '').trim()
    if (outer !== '' && NON_SPEECH_AUDIO_RE.test(outer) && !EXPLICIT_SPEECH_CUE_RE.test(outer)) {
      return null
    }
    const script = stripOuterQuotes(quotedMatch[1])
    if (script.length >= 2) {
      return {
        script,
        voiceCategory: inferVoiceCategoryFromCues(outer),
        tone: inferToneFromCues(outer)
      }
    }
  }

  const colonMatch = SPEAKER_COLON_RE.exec(trimmed)
  if (colonMatch != null) {
    const prefix = colonMatch[1].trim()
    const script = stripOuterQuotes(colonMatch[2])
    if (script.length >= 2) {
      return {
        script,
        voiceCategory: inferVoiceCategoryFromCues(prefix),
        tone: inferToneFromCues(prefix)
      }
    }
  }

  if (EXPLICIT_SPEECH_CUE_RE.test(trimmed) && !NON_SPEECH_AUDIO_RE.test(trimmed)) {
    const stripped = stripOuterQuotes(trimmed.replace(LEADING_SPEECH_WRAPPER_RE, ''))
    const script = stripped.length >= 2 ? stripped : trimmed
    return {
      script,
      voiceCategory: inferVoiceCategoryFromCues(trimmed),
      tone: inferToneFromCues(trimmed)
    }
  }

  return null
}
