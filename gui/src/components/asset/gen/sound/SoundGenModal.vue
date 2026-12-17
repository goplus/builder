<script lang="ts">
export type SoundGenMode = 'sound' | 'speech'

const CANDIDATE_COUNT = 4
</script>

<script setup lang="ts">
import { computed, markRaw, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { enrichSoundSettings, type SpeechVoice } from '@/apis/aigc'
import { AssetType } from '@/apis/asset'
import { fromBlob } from '@/models/common/file'
import { asset2Sound } from '@/models/game/common/asset'
import { ensureValidSoundName } from '@/models/game/common/asset-name'
import { getProjectSettings } from '@/models/game/gen/common'
import type { GameProject } from '@/models/game/project'
import { Sound } from '@/models/game/sound'
import { UIButton, UIModal, UIModalClose, useConfirmDialog } from '@/components/ui'
import SoundItem from '@/components/asset/library/SoundItem.vue'
import AssetSuggestions from '../common/AssetSuggestions.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import { useAssetSuggestions } from '../common/use-asset-suggestions'
import leftBottomBgUrl from '../common/phase-settings-left-bottom-bg.png'
import rightTopBgUrl from '../common/phase-settings-right-top-bg.png'
import {
  derivePromptBaseName,
  generateSoundSamples,
  generateSpeechSample,
  getVoicePreview,
  useSoundPreviewPlayer,
  type SoundSample
} from './audio'
import {
  DEFAULT_SOUND_TYPE,
  DEFAULT_SPEECH_SPEED,
  DEFAULT_SPEECH_TONE,
  DEFAULT_SPEECH_VOICE_CATEGORY,
  DEFAULT_SPEECH_VOICE_ID,
  SOUND_TYPE_OPTIONS,
  SPEECH_SPEED_OPTIONS,
  SPEECH_TONE_OPTIONS,
  findSpeechVoiceActor,
  getSoundDurationOptions,
  type SoundDurationValue,
  type SoundTypeValue,
  type SpeechToneValue,
  type SpeechVoiceCategory
} from './options'
import SoundOptionSelector from './SoundOptionSelector.vue'
import SoundTakeCard from './SoundTakeCard.vue'
import SpeechResultCard from './SpeechResultCard.vue'
import SpeechVoiceSelector from './SpeechVoiceSelector.vue'

const props = withDefaults(
  defineProps<{
    visible: boolean
    project?: GameProject | null
    initialMode?: SoundGenMode
    librarySearchEnabled?: boolean
  }>(),
  {
    project: null,
    initialMode: 'sound',
    librarySearchEnabled: true
  }
)

const emit = defineEmits<{
  resolved: [Sound]
  cancelled: []
}>()

const i18n = useI18n()
const { t } = i18n
const confirm = useConfirmDialog()

const mode = ref<SoundGenMode>(props.initialMode)

// Sound & Music mode state
const soundDescription = ref('')
const soundType = ref<SoundTypeValue>(DEFAULT_SOUND_TYPE)
const soundDuration = ref<SoundDurationValue>(null)
const soundEnrichedName = ref('')
const soundEnriched = ref(false)
const soundEnriching = ref(false)
const soundGenerating = ref(false)
const soundResults = ref<Array<SoundSample | null>>([])
const soundSelected = ref<number | null>(null)

// Character Voiceover (speech) mode state
const speechPrompt = ref('')
const voiceCategory = ref<SpeechVoiceCategory>(DEFAULT_SPEECH_VOICE_CATEGORY)
const voiceId = ref<SpeechVoice>(DEFAULT_SPEECH_VOICE_ID)
const speechTone = ref<SpeechToneValue>(DEFAULT_SPEECH_TONE)
const speed = ref<number>(DEFAULT_SPEECH_SPEED)
const speechGenerating = ref(false)
const speechResult = ref<SoundSample | null>(null)
const speechResultPrompt = ref('')
const speechResultVoiceId = ref<SpeechVoice>(DEFAULT_SPEECH_VOICE_ID)

let enrichController: AbortController | null = null
let soundGenerateController: AbortController | null = null
let speechGenerateController: AbortController | null = null

const isSpeechMode = computed(() => mode.value === 'speech')
const activeDescription = computed(() => (isSpeechMode.value ? speechPrompt.value : soundDescription.value))
const activeGenerating = computed(() => (isSpeechMode.value ? speechGenerating.value : soundGenerating.value))
const durationOptions = computed(() => getSoundDurationOptions(soundType.value))

const isLibrarySearchEnabled = computed(
  () => props.librarySearchEnabled && !isSpeechMode.value && !soundGenerating.value && soundResults.value.length === 0
)

const {
  keyword: suggestionKeyword,
  suggestions: librarySuggestions,
  isLoading: isSuggestionsLoading,
  selected: selectedLibraryAsset,
  toggle: toggleSelectedLibraryAsset
} = useAssetSuggestions(AssetType.Sound, soundDescription, isLibrarySearchEnabled)

const selectedSample = computed(() => {
  if (isSpeechMode.value) return speechResult.value
  return soundSelected.value == null ? null : soundResults.value[soundSelected.value] ?? null
})
const isBusyAdopting = computed(() => adopting.value || adoptingLibraryAsset.value)
const activeInputDisabled = computed(() => activeGenerating.value || isBusyAdopting.value)
const soundSubmitDisabled = computed(
  () => soundGenerating.value || isBusyAdopting.value || soundEnriching.value || soundDescription.value.trim() === ''
)
const speechSubmitDisabled = computed(
  () => speechGenerating.value || isBusyAdopting.value || speechPrompt.value.trim() === ''
)

const inputPlaceholder = computed(() =>
  isSpeechMode.value
    ? t({
        zh: '输入角色要说的话，例如：出发吧，一起去森林探险！',
        en: 'Enter lines for the character to say, e.g. Let’s go explore the forest!'
      })
    : t({
        zh: '描述你想生成的音效或配乐，例如：清脆的魔法跳跃声、欢快的森林背景乐',
        en: 'Describe the sound effect or music, e.g. crisp magic jump sound, upbeat forest BGM'
      })
)

type PlayingKey =
  | { kind: 'sound'; index: number }
  | { kind: 'speech' }
  | { kind: 'voice-preview'; voiceId: SpeechVoice }

const { playing, playingProgress, startPlayback, seekPlayback, stopPlayback } = useSoundPreviewPlayer<PlayingKey>()

const playingVoiceId = computed(() => (playing.value?.kind === 'voice-preview' ? playing.value.voiceId : null))
const isSpeechPlaying = computed(() => playing.value?.kind === 'speech')
const speechPlayhead = ref(0)
const speechProgress = computed(() => (isSpeechPlaying.value ? playingProgress.value : speechPlayhead.value))

watch(isSpeechPlaying, (nextPlaying, prevPlaying) => {
  if (prevPlaying && !nextPlaying) {
    speechPlayhead.value = 0
  }
})

function focusTextarea() {
  const textarea = bodyRef.value?.querySelector('textarea')
  if (textarea instanceof HTMLTextAreaElement) {
    textarea.focus({ preventScroll: true })
  }
}

let switchingMode = false

function clearSoundOutputs() {
  enrichController?.abort()
  enrichController = null
  soundEnriching.value = false

  soundGenerateController?.abort()
  soundGenerateController = null
  soundGenerating.value = false
  soundResults.value = []
  soundSelected.value = null
}

function clearSpeechOutputs() {
  speechGenerateController?.abort()
  speechGenerateController = null
  speechGenerating.value = false
  speechResult.value = null
  speechPlayhead.value = 0
}

const handleSelectMode = useMessageHandle(
  async (nextMode: SoundGenMode) => {
    if (isBusyAdopting.value || switchingMode || mode.value === nextMode) return

    const leavingSpeech = isSpeechMode.value
    const isGenerating = leavingSpeech ? speechGenerating.value : soundGenerating.value
    const hasOutputs = leavingSpeech ? speechResult.value != null : soundResults.value.length > 0

    if (isGenerating || hasOutputs) {
      switchingMode = true
      try {
        await confirm({
          title: t({ zh: '切换模式？', en: 'Switch mode?' }),
          content: isGenerating
            ? t({
                zh: '切换后将中止当前生成，并清空本页的声音结果。',
                en: 'Switching modes will cancel the current generation and clear results on this tab.'
              })
            : t({
                zh: '切换后将清空当前已生成的声音，确认继续吗？',
                en: 'Switching modes will clear the sounds generated on this tab. Continue?'
              }),
          confirmText: t({ zh: '切换', en: 'Switch' })
        })
      } catch (error) {
        if (error instanceof Cancelled) return
        throw error
      } finally {
        switchingMode = false
      }
      if (isBusyAdopting.value || mode.value === nextMode) return
    }

    stopPlayback()
    if (leavingSpeech) {
      clearSpeechOutputs()
    } else {
      clearSoundOutputs()
    }
    mode.value = nextMode
    // Wait for the switched mode's SettingsInput textarea to mount before moving focus.
    await nextTick()
    focusTextarea()
  },
  { zh: '切换模式失败', en: 'Failed to switch mode' }
).fn

function handleUpdateSoundType(nextType: SoundTypeValue) {
  soundType.value = nextType
  if (soundDuration.value != null) {
    const allowed = getSoundDurationOptions(nextType).some((option) => option.value === soundDuration.value)
    if (!allowed) {
      soundDuration.value = null
    }
  }
}

function handleUpdateDescription(nextValue: string) {
  if (isSpeechMode.value) {
    speechPrompt.value = nextValue
    return
  }
  soundDescription.value = nextValue
  if (nextValue.trim() === '') {
    soundEnriched.value = false
    soundEnrichedName.value = ''
  }
}

function soundTakeCardName(index: number) {
  const fallback = t({ zh: '声音', en: 'sound' })
  const base =
    soundEnrichedName.value.trim() !== ''
      ? soundEnrichedName.value.trim()
      : derivePromptBaseName(soundDescription.value, fallback)
  return `${base} ${index + 1}`
}

const speechResultTitle = computed(() =>
  derivePromptBaseName(speechResultPrompt.value || speechPrompt.value, t({ zh: '角色配音', en: 'voiceover' }))
)

function adoptSoundName() {
  if (isSpeechMode.value) {
    const voiceLabel = t(findSpeechVoiceActor(speechResultVoiceId.value).label)
    return `${speechResultTitle.value} ${voiceLabel}`
  }
  return soundTakeCardName(soundSelected.value ?? 0)
}

function isSoundTakePlaying(index: number) {
  return playing.value?.kind === 'sound' && playing.value.index === index
}

async function playSoundTake(index: number) {
  const sample = soundResults.value[index]
  if (sample == null) return
  await startPlayback(sample.blob, sample.seconds, { kind: 'sound', index })
}

function selectSoundTake(index: number) {
  if (soundResults.value[index] == null || isBusyAdopting.value) return
  soundSelected.value = index
}

async function playVoicePreview(id: SpeechVoice) {
  const preview = await getVoicePreview(id)
  await startPlayback(preview.blob, preview.seconds, { kind: 'voice-preview', voiceId: id })
}

async function playSpeechTrack() {
  const sample = speechResult.value
  if (sample == null) return
  const startRatio = speechPlayhead.value >= 0.99 ? 0 : speechPlayhead.value
  await startPlayback(sample.blob, sample.seconds, { kind: 'speech' }, startRatio)
}

function seekSpeechTrack(ratio: number) {
  const sample = speechResult.value
  if (sample == null || isBusyAdopting.value) return
  const clamped = Math.max(0, Math.min(1, ratio))
  speechPlayhead.value = clamped
  if (isSpeechPlaying.value) {
    seekPlayback(sample.seconds, { kind: 'speech' }, clamped, (a, b) => a.kind === 'speech' && b.kind === 'speech')
  }
}

function abortActiveWork() {
  enrichController?.abort()
  enrichController = null
  soundEnriching.value = false

  soundGenerateController?.abort()
  soundGenerateController = null
  soundGenerating.value = false

  speechGenerateController?.abort()
  speechGenerateController = null
  speechGenerating.value = false
}

const handleEnrich = useMessageHandle(
  async () => {
    const trimmed = soundDescription.value.trim()
    if (trimmed === '' || soundGenerating.value || isBusyAdopting.value || soundEnriching.value) return

    enrichController?.abort()
    const controller = new AbortController()
    enrichController = controller
    soundEnriching.value = true

    try {
      const enrichedSettings = await enrichSoundSettings(
        trimmed,
        {
          ...(soundEnrichedName.value.trim() !== '' ? { name: soundEnrichedName.value.trim() } : {}),
          description: trimmed,
          category: soundType.value === 'auto' ? 'unspecified' : soundType.value,
          ...(soundDuration.value != null ? { duration: soundDuration.value } : {})
        },
        props.project != null ? getProjectSettings(props.project) : undefined,
        i18n.lang.value,
        controller.signal
      )
      if (controller.signal.aborted) return
      soundDescription.value = enrichedSettings.description
      soundEnrichedName.value = enrichedSettings.name ?? ''
      if (enrichedSettings.category === 'effect' || enrichedSettings.category === 'music') {
        handleUpdateSoundType(enrichedSettings.category)
      }
      soundEnriched.value = true
    } finally {
      if (enrichController === controller) {
        enrichController = null
        soundEnriching.value = false
      }
    }
  },
  { zh: '丰富声音细节失败', en: 'Failed to enrich sound details' }
).fn

const generateSound = useMessageHandle(
  async () => {
    const trimmed = soundDescription.value.trim()
    if (trimmed === '' || isBusyAdopting.value || soundEnriching.value) return

    stopPlayback()

    soundGenerateController?.abort()
    const controller = new AbortController()
    soundGenerateController = controller
    soundGenerating.value = true
    soundSelected.value = null
    soundResults.value = Array.from({ length: CANDIDATE_COUNT }, () => null)

    const category = soundType.value === 'auto' ? 'unspecified' : soundType.value

    try {
      await generateSoundSamples(
        {
          ...(soundEnrichedName.value.trim() !== '' ? { name: soundEnrichedName.value.trim() } : {}),
          category,
          description: trimmed,
          ...(soundDuration.value != null ? { duration: soundDuration.value } : {})
        },
        CANDIDATE_COUNT,
        controller.signal,
        (index, sample) => {
          if (controller.signal.aborted) return
          soundResults.value[index] = markRaw(sample)
        }
      )
    } catch (error) {
      if (controller.signal.aborted) return
      soundResults.value = []
      soundSelected.value = null
      throw error
    } finally {
      if (soundGenerateController === controller) {
        soundGenerateController = null
        soundGenerating.value = false
      }
    }
  },
  { zh: '生成声音失败', en: 'Failed to generate sounds' }
).fn

const generateSpeech = useMessageHandle(
  async () => {
    const trimmed = speechPrompt.value.trim()
    if (trimmed === '' || isBusyAdopting.value) return

    stopPlayback()

    speechGenerateController?.abort()
    const controller = new AbortController()
    speechGenerateController = controller
    speechGenerating.value = true
    speechResult.value = null
    speechPlayhead.value = 0
    speechResultPrompt.value = trimmed
    speechResultVoiceId.value = voiceId.value

    try {
      const sample = await generateSpeechSample(
        {
          category: 'speech',
          text: trimmed,
          voice: voiceId.value,
          speed: speed.value,
          ...(speechTone.value !== 'auto' ? { tone: speechTone.value } : {})
        },
        controller.signal
      )
      if (!controller.signal.aborted) {
        speechResult.value = markRaw(sample)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      speechResult.value = null
      throw error
    } finally {
      if (speechGenerateController === controller) {
        speechGenerateController = null
        speechGenerating.value = false
      }
    }
  },
  { zh: '生成角色配音失败', en: 'Failed to generate voiceover' }
).fn

function handleInputKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    if (isSpeechMode.value) {
      if (!speechSubmitDisabled.value) generateSpeech()
      return
    }
    if (soundSubmitDisabled.value) return
    if (soundEnriched.value) {
      generateSound()
    } else {
      handleEnrich()
    }
  }
}

const { fn: adopt, isLoading: adopting } = useMessageHandle(
  async () => {
    const sample = selectedSample.value
    if (sample == null) return
    if (!isSpeechMode.value && soundSelected.value == null) return

    stopPlayback()
    const name = ensureValidSoundName(adoptSoundName(), props.project)
    const ext = sample.blob.type === 'audio/mpeg' || sample.blob.type === 'audio/mp3' ? 'mp3' : 'wav'
    const file = fromBlob(`${name}.${ext}`, sample.blob)
    const sound = await Sound.create(name, file)

    abortActiveWork()
    emit('resolved', sound)
  },
  { zh: '创建声音失败', en: 'Failed to create sound' }
)

const { fn: adoptLibraryAsset, isLoading: adoptingLibraryAsset } = useMessageHandle(
  async () => {
    const asset = selectedLibraryAsset.value
    if (asset == null) throw new Error('no asset selected')

    stopPlayback()
    const sound = await asset2Sound(asset)
    abortActiveWork()
    emit('resolved', sound)
  },
  { zh: '使用素材失败', en: 'Failed to use asset' }
)

const close = useMessageHandle(
  async () => {
    if (isBusyAdopting.value) return
    stopPlayback()

    const hasUnsavedWork =
      soundEnriching.value ||
      soundGenerating.value ||
      speechGenerating.value ||
      soundResults.value.length > 0 ||
      speechResult.value != null ||
      soundDescription.value.trim() !== '' ||
      speechPrompt.value.trim() !== ''
    if (hasUnsavedWork) {
      await confirm({
        title: t({ zh: '退出声音生成？', en: 'Exit sound generation?' }),
        content: t({
          zh: '退出后，这次输入的内容和已生成的声音都不会保存。',
          en: "If you exit, your input and any sounds generated here won't be saved."
        }),
        confirmText: t({ zh: '退出', en: 'Exit' })
      })
    }

    abortActiveWork()
    emit('cancelled')
  },
  { zh: '关闭窗口失败', en: 'Failed to close the window' }
).fn

onBeforeUnmount(() => {
  abortActiveWork()
})

const bodyRef = ref<HTMLElement | null>(null)

watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return
    // Wait for UIModal content to render into the DOM before focusing the prompt textarea.
    await nextTick()
    focusTextarea()
  },
  { immediate: true, flush: 'post' }
)

const backdropStyle = {
  backgroundImage: `url(${leftBottomBgUrl}), url(${rightTopBgUrl})`
}
</script>

<template>
  <UIModal
    style="width: 1076px; height: min(800px, calc(100dvh - 32px))"
    :visible="visible"
    :radar="{ name: 'sound-generation-modal', desc: 'Modal for generating sounds and character voiceovers' }"
    aria-labelledby="sound-generation-title"
    mask-closable
    @update:visible="close"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 id="sound-generation-title" class="text-xl text-title">
        {{ $t({ zh: '生成声音', en: 'Sound Generator' }) }}
      </h2>
      <UIModalClose class="close" @click="close" />
    </header>

    <main
      ref="bodyRef"
      v-radar="{ name: 'sound-generation', desc: 'Interface for generating and selecting sounds or voiceovers' }"
      class="sound-gen-body flex-[1_1_0] min-h-0 flex flex-col items-stretch"
      :style="backdropStyle"
      @keydown="handleInputKeydown"
    >
      <LayoutWithPreview :has-preview="false">
        <div class="flex flex-col items-center gap-3">
          <div
            v-radar="{ name: 'sound-gen-mode', desc: 'Switch between Sound & Music and Voiceover generation modes' }"
            role="tablist"
            class="inline-flex items-center gap-1 rounded-lg bg-grey-300 p-1 select-none"
          >
            <button
              v-radar="{ name: 'mode-sound', desc: 'Generate sound effects or background music' }"
              type="button"
              role="tab"
              :aria-selected="!isSpeechMode"
              :disabled="isBusyAdopting"
              class="h-8 flex items-center gap-1.5 rounded-md border-none px-4 text-sm font-medium transition-colors"
              :class="
                !isSpeechMode
                  ? 'bg-grey-100 text-grey-1000 shadow-control cursor-default'
                  : 'bg-transparent text-grey-800 hover:text-grey-1000 cursor-pointer'
              "
              @click="handleSelectMode('sound')"
            >
              <svg
                class="h-4 w-4 flex-none"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M2.5 8V8.01M5.25 5.25V10.75M8 3V13M10.75 5.25V10.75M13.5 7V9"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
              </svg>
              <span>{{ $t({ zh: '音效 / 音乐', en: 'Sound & Music' }) }}</span>
            </button>

            <button
              v-radar="{ name: 'mode-speech', desc: 'Synthesize character voiceover from lines' }"
              type="button"
              role="tab"
              :aria-selected="isSpeechMode"
              :disabled="isBusyAdopting"
              class="h-8 flex items-center gap-1.5 rounded-md border-none px-4 text-sm font-medium transition-colors"
              :class="
                isSpeechMode
                  ? 'bg-grey-100 text-grey-1000 shadow-control cursor-default'
                  : 'bg-transparent text-grey-800 hover:text-grey-1000 cursor-pointer'
              "
              @click="handleSelectMode('speech')"
            >
              <svg
                class="h-4 w-4 flex-none"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <rect x="5.75" y="2.25" width="4.5" height="7" rx="2.25" stroke="currentColor" stroke-width="1.4" />
                <path
                  d="M3.5 7.5C3.5 9.985 5.515 12 8 12C10.485 12 12.5 9.985 12.5 7.5M8 12V14M5.75 14H10.25"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
              <span>{{ $t({ zh: '角色配音', en: 'Voiceover' }) }}</span>
            </button>
          </div>

          <SettingsInput
            v-radar="{
              name: isSpeechMode ? 'speech-synthesis-settings' : 'sound-generation-settings',
              desc: isSpeechMode
                ? 'Enter character lines and choose voice, tone, and speed to synthesize voiceover'
                : 'Enter a sound description, or enrich details to generate sounds'
            }"
            :description="activeDescription"
            :placeholder="inputPlaceholder"
            :enrichable="!isSpeechMode"
            :enriching="!isSpeechMode && soundEnriching"
            :disabled="activeInputDisabled"
            @update:description="handleUpdateDescription"
            @enrich="handleEnrich"
          >
            <template #extra>
              <template v-if="!isSpeechMode">
                <SoundOptionSelector
                  :value="soundType"
                  :options="SOUND_TYPE_OPTIONS"
                  :label="{ zh: '类型', en: 'Type' }"
                  :menu-title="{ zh: '声音类型', en: 'Sound type' }"
                  radar-name="sound-type-selector"
                  radar-desc="Click to select sound type"
                  option-radar-name="sound-type-option"
                  option-radar-desc-prefix="Select sound type"
                  :disabled="activeInputDisabled || soundEnriching"
                  @update:value="handleUpdateSoundType"
                />
                <SoundOptionSelector
                  v-model:value="soundDuration"
                  :options="durationOptions"
                  :label="{ zh: '时长', en: 'Duration' }"
                  radar-name="sound-duration-selector"
                  radar-desc="Click to select target sound duration"
                  option-radar-name="sound-duration-option"
                  option-radar-desc-prefix="Select duration"
                  :disabled="activeInputDisabled || soundEnriching"
                />
              </template>
              <template v-else>
                <SpeechVoiceSelector
                  v-model:category="voiceCategory"
                  v-model:voice="voiceId"
                  :disabled="activeInputDisabled"
                  :playing-voice="playingVoiceId"
                  :playing-progress="playingVoiceId != null ? playingProgress : 0"
                  :play-voice="playVoicePreview"
                  @stop-preview="stopPlayback"
                />
                <SoundOptionSelector
                  v-model:value="speechTone"
                  :options="SPEECH_TONE_OPTIONS"
                  :label="{ zh: '语气', en: 'Tone' }"
                  radar-name="tone-selector"
                  radar-desc="Click to select speech delivery tone"
                  option-radar-name="tone-option"
                  option-radar-desc-prefix="Select tone"
                  :disabled="activeInputDisabled"
                />
                <SoundOptionSelector
                  v-model:value="speed"
                  :options="SPEECH_SPEED_OPTIONS"
                  :label="{ zh: '语速', en: 'Speed' }"
                  radar-name="speed-selector"
                  radar-desc="Click to select speech synthesis speed"
                  option-radar-name="speed-option"
                  option-radar-desc-prefix="Select speech speed"
                  :disabled="activeInputDisabled"
                />
              </template>
            </template>

            <template #submit>
              <EnrichableSubmitButton
                v-if="!isSpeechMode"
                :radar="{ name: 'submit', desc: 'Click to generate sounds' }"
                :enriched="soundEnriched"
                :enriching="soundEnriching"
                :disabled="soundSubmitDisabled"
                :loading="soundGenerating"
                @enrich="handleEnrich"
                @submit="generateSound"
              >
                {{
                  soundResults.length > 0 && !soundGenerating
                    ? $t({ zh: '重新生成', en: 'Regenerate' })
                    : $t({ zh: '生成', en: 'Generate' })
                }}
              </EnrichableSubmitButton>

              <UIButton
                v-else
                v-radar="{ name: 'submit', desc: 'Click to synthesize voiceover' }"
                type="primary"
                :disabled="speechSubmitDisabled"
                :loading="speechGenerating"
                @click="generateSpeech"
              >
                {{
                  speechResult != null && !speechGenerating
                    ? $t({ zh: '重新生成', en: 'Regenerate' })
                    : $t({ zh: '生成', en: 'Generate' })
                }}
              </UIButton>
            </template>
          </SettingsInput>
        </div>

        <div class="min-h-42.5">
          <AssetSuggestions
            v-if="isLibrarySearchEnabled"
            :type="AssetType.Sound"
            :loading="isSuggestionsLoading"
            :keyword="suggestionKeyword"
            :suggestions="librarySuggestions"
            :selected="selectedLibraryAsset"
            @toggle="toggleSelectedLibraryAsset"
          >
            <template #item="{ asset, selected, onClick }">
              <SoundItem :asset="asset" :selected="selected" @click="onClick" />
            </template>
          </AssetSuggestions>
          <section
            v-else-if="isSpeechMode && (speechGenerating || speechResult != null)"
            v-radar="{
              name: 'speech-result',
              desc: 'Synthesized voiceover audio track'
            }"
            class="flex flex-col items-center gap-3"
          >
            <SpeechResultCard
              :name="speechResultTitle"
              :sample="speechResult"
              :playing="isSpeechPlaying"
              :progress="speechProgress"
              :disabled="isBusyAdopting"
              :play="playSpeechTrack"
              @stop="stopPlayback"
              @seek="seekSpeechTrack"
            />

            <p class="text-center text-xs text-hint-2">
              <span v-if="speechGenerating" role="status">
                {{ $t({ zh: '正在合成角色配音...', en: 'Synthesizing voiceover...' }) }}
              </span>
              <template v-else>
                {{
                  $t({
                    zh: '试听这段配音，或者调整参数重新生成。',
                    en: 'Preview the voiceover, or adjust settings to regenerate.'
                  })
                }}
              </template>
            </p>
          </section>
          <section
            v-else-if="!isSpeechMode && soundResults.length > 0"
            v-radar="{
              name: 'sound-selector',
              desc: 'Selector for choosing from generated sounds'
            }"
            class="flex flex-col items-center gap-3"
          >
            <ul class="m-0 flex list-none flex-nowrap items-center content-center justify-center gap-2 p-0">
              <li v-for="(sample, index) in soundResults" :key="`sound-${index}`">
                <SoundTakeCard
                  :name="soundTakeCardName(index)"
                  :sample="sample"
                  :active="soundSelected === index"
                  :playing="isSoundTakePlaying(index)"
                  :progress="isSoundTakePlaying(index) ? playingProgress : 0"
                  :disabled="isBusyAdopting"
                  :play="() => playSoundTake(index)"
                  @select="selectSoundTake(index)"
                  @stop="stopPlayback"
                />
              </li>
            </ul>

            <p class="text-center text-xs text-hint-2">
              <span v-if="soundGenerating" role="status">
                {{ $t({ zh: '正在生成声音...', en: 'Generating sounds...' }) }}
              </span>
              <template v-else>
                {{
                  $t({
                    zh: '选择你最喜欢的一个声音，或者重新生成。',
                    en: 'Select the sound you like the most, or generate new ones.'
                  })
                }}
              </template>
            </p>
          </section>
        </div>
      </LayoutWithPreview>

      <footer class="w-full flex-none flex items-center justify-end gap-4 px-6 py-5">
        <UIButton
          v-if="!isSpeechMode && selectedLibraryAsset != null"
          v-radar="{ name: 'use', desc: 'Click to use the selected library asset' }"
          type="primary"
          size="large"
          :loading="adoptingLibraryAsset"
          @click="adoptLibraryAsset"
        >
          {{ $t({ zh: '采用', en: 'Use' }) }}
        </UIButton>
        <UIButton
          v-else
          v-radar="{ name: 'use', desc: 'Use the selected sound in the project' }"
          type="primary"
          size="large"
          :loading="adopting"
          :disabled="selectedSample == null"
          @click="adopt"
        >
          {{ $t({ zh: '采用', en: 'Use' }) }}
        </UIButton>
      </footer>
    </main>
  </UIModal>
</template>

<style scoped>
.sound-gen-body {
  background-position:
    left bottom,
    right -50px;
  background-repeat: no-repeat, no-repeat;
  background-size:
    520px auto,
    180px auto;
}
</style>
