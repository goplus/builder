<script lang="ts">
export type SoundGenMode = 'sound' | 'speech'

const CANDIDATE_COUNT = 4
</script>

<script setup lang="ts">
import { computed, markRaw, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { enrichSoundSettings, type SpeechTone } from '@/apis/aigc'
import { fromBlob } from '@/models/common/file'
import { ensureValidSoundName } from '@/models/spx/common/asset-name'
import { getProjectSettings } from '@/models/spx/gen/common'
import type { SpxProject } from '@/models/spx/project'
import { Sound } from '@/models/spx/sound'
import { UIButton, UIModal, UIModalClose, useConfirmDialog } from '@/components/ui'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import leftBottomBgUrl from '../common/phase-settings-left-bottom-bg.png'
import rightTopBgUrl from '../common/phase-settings-right-top-bg.png'
import SoundDurationSelector, { getSoundDurationOptions, type SoundDurationValue } from './SoundDurationSelector.vue'
import SoundTakeCard from './SoundTakeCard.vue'
import SoundTypeSelector, { DEFAULT_SOUND_TYPE, type SoundTypeValue } from './SoundTypeSelector.vue'
import SpeechSpeedSelector, { DEFAULT_SPEECH_SPEED } from './SpeechSpeedSelector.vue'
import SpeechToneSelector, { DEFAULT_SPEECH_TONE } from './SpeechToneSelector.vue'
import SpeechVoiceSelector, {
  DEFAULT_SPEECH_VOICE_CATEGORY,
  SPEECH_VOICES_BY_CATEGORY,
  type SpeechVoiceCategory
} from './SpeechVoiceSelector.vue'
import { derivePromptBaseName, useSoundPreviewPlayer } from './audio-preview'
import { enrichDemoSoundSettings, generateSoundTakes, shouldUseSoundDemo, type Sample } from './samples'
import { detectSpeechIntent } from './speech-intent'

const props = withDefaults(
  defineProps<{
    visible: boolean
    project?: SpxProject | null
    initialMode?: SoundGenMode
  }>(),
  {
    project: null,
    initialMode: 'sound'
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
const soundResults = ref<Array<Sample | null>>([])
const soundSelected = ref<number | null>(null)
const dismissedSuggestionSource = ref<string | null>(null)

// Character Voiceover (speech) mode state
const speechPrompt = ref('')
const voiceCategory = ref<SpeechVoiceCategory>(DEFAULT_SPEECH_VOICE_CATEGORY)
const speechTone = ref<SpeechTone>(DEFAULT_SPEECH_TONE)
const speed = ref<number>(DEFAULT_SPEECH_SPEED)
const speechGenerating = ref(false)
const speechResults = ref<Array<Sample | null>>([])
const speechResultCategory = ref<SpeechVoiceCategory>(DEFAULT_SPEECH_VOICE_CATEGORY)
const speechSelected = ref<number | null>(null)

let enrichController: AbortController | null = null
let soundGenerateController: AbortController | null = null
let speechGenerateController: AbortController | null = null

const isSpeechMode = computed(() => mode.value === 'speech')
const activeDescription = computed(() => (isSpeechMode.value ? speechPrompt.value : soundDescription.value))
const activeResults = computed(() => (isSpeechMode.value ? speechResults.value : soundResults.value))
const activeSelected = computed(() => (isSpeechMode.value ? speechSelected.value : soundSelected.value))
const activeGenerating = computed(() => (isSpeechMode.value ? speechGenerating.value : soundGenerating.value))

const selectedSample = computed(() =>
  activeSelected.value == null ? null : activeResults.value[activeSelected.value] ?? null
)
const activeInputDisabled = computed(() => activeGenerating.value || adopting.value)
const soundSubmitDisabled = computed(
  () => soundGenerating.value || adopting.value || soundEnriching.value || soundDescription.value.trim() === ''
)
const speechSubmitDisabled = computed(
  () => speechGenerating.value || adopting.value || speechPrompt.value.trim() === ''
)

const speechSuggestion = computed(() => {
  if (isSpeechMode.value || soundEnriching.value || soundGenerating.value) return null
  const trimmed = soundDescription.value.trim()
  if (trimmed === '' || dismissedSuggestionSource.value === trimmed) return null
  return detectSpeechIntent(trimmed)
})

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

type PlayingKey = { mode: SoundGenMode; index: number }

const { playing, playingProgress, startPlayback, stopPlayback } = useSoundPreviewPlayer<PlayingKey>()

function focusTextarea() {
  const textarea = bodyRef.value?.querySelector('textarea')
  if (textarea instanceof HTMLTextAreaElement) {
    textarea.focus({ preventScroll: true })
  }
}

async function handleSelectMode(nextMode: SoundGenMode) {
  if (adopting.value || mode.value === nextMode) return
  stopPlayback()
  mode.value = nextMode
  await nextTick()
  focusTextarea()
}

async function handleAcceptSpeechSuggestion() {
  const suggestion = speechSuggestion.value
  if (suggestion == null || adopting.value) return
  stopPlayback()
  speechPrompt.value = suggestion.script
  if (suggestion.voiceCategory != null) {
    voiceCategory.value = suggestion.voiceCategory
  }
  if (suggestion.tone != null) {
    speechTone.value = suggestion.tone
  }
  if (soundResults.value.length === 0 && !soundGenerating.value && !soundEnriching.value) {
    soundDescription.value = ''
    soundEnriched.value = false
    soundEnrichedName.value = ''
  }
  dismissedSuggestionSource.value = null
  mode.value = 'speech'
  await nextTick()
  focusTextarea()
}

function handleDismissSpeechSuggestion() {
  dismissedSuggestionSource.value = soundDescription.value.trim()
}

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
    dismissedSuggestionSource.value = null
  } else if (dismissedSuggestionSource.value !== null && dismissedSuggestionSource.value !== nextValue.trim()) {
    dismissedSuggestionSource.value = null
  }
}

function takeCardName(index: number) {
  if (isSpeechMode.value) {
    const actors = SPEECH_VOICES_BY_CATEGORY[speechResultCategory.value]
    return t(actors[index % actors.length].label)
  }
  const fallback = t({ zh: '声音', en: 'sound' })
  const base =
    soundEnrichedName.value.trim() !== ''
      ? soundEnrichedName.value.trim()
      : derivePromptBaseName(soundDescription.value, fallback)
  return `${base} ${index + 1}`
}

function adoptSoundName(index: number) {
  if (isSpeechMode.value) {
    const base = derivePromptBaseName(speechPrompt.value, t({ zh: '角色配音', en: 'voiceover' }))
    const actors = SPEECH_VOICES_BY_CATEGORY[speechResultCategory.value]
    const voiceLabel = t(actors[index % actors.length].label)
    return `${base} ${voiceLabel}`
  }
  return takeCardName(index)
}

function isTakePlaying(index: number) {
  return playing.value?.mode === mode.value && playing.value.index === index
}

async function playTake(index: number) {
  const sample = activeResults.value[index]
  if (sample == null) return
  await startPlayback(sample.blob, sample.seconds, { mode: mode.value, index })
}

function selectTake(index: number) {
  if (activeResults.value[index] == null || adopting.value) return
  if (isSpeechMode.value) {
    speechSelected.value = index
  } else {
    soundSelected.value = index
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
    if (trimmed === '' || soundGenerating.value || adopting.value || soundEnriching.value) return

    enrichController?.abort()
    const controller = new AbortController()
    enrichController = controller
    soundEnriching.value = true

    try {
      const enrichedSettings = shouldUseSoundDemo(props.project)
        ? await enrichDemoSoundSettings(trimmed, i18n.lang.value, controller.signal, soundType.value)
        : await enrichSoundSettings(
            trimmed,
            {
              name: soundEnrichedName.value,
              description: trimmed
            },
            props.project != null ? getProjectSettings(props.project) : undefined,
            i18n.lang.value,
            controller.signal
          )
      if (controller.signal.aborted) return
      soundDescription.value = enrichedSettings.description
      soundEnrichedName.value = enrichedSettings.name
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
    if (trimmed === '' || adopting.value || soundEnriching.value) return

    stopPlayback()

    soundGenerateController?.abort()
    const controller = new AbortController()
    soundGenerateController = controller
    soundGenerating.value = true
    soundSelected.value = null
    soundResults.value = Array.from({ length: CANDIDATE_COUNT }, () => null)

    const kind = soundType.value === 'music' ? 'music' : soundType.value === 'effect' ? 'effect' : 'sound'
    const prompt =
      soundType.value === 'ambience' && !/环境|氛围|ambient|ambience/i.test(trimmed)
        ? i18n.lang.value === 'zh'
          ? `环境氛围声，${trimmed}`
          : `Ambient soundscape, ${trimmed}`
        : trimmed

    try {
      await generateSoundTakes(
        {
          kind,
          prompt,
          ...(soundDuration.value != null ? { duration: soundDuration.value } : {})
        },
        CANDIDATE_COUNT,
        controller.signal,
        (index, sample) => {
          if (controller.signal.aborted) return
          soundResults.value[index] = markRaw(sample)
        },
        { demo: shouldUseSoundDemo(props.project) }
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
    if (trimmed === '' || adopting.value) return

    stopPlayback()

    speechGenerateController?.abort()
    const controller = new AbortController()
    speechGenerateController = controller
    speechGenerating.value = true
    speechSelected.value = null
    speechResultCategory.value = voiceCategory.value
    speechResults.value = Array.from({ length: CANDIDATE_COUNT }, () => null)

    try {
      await generateSoundTakes(
        {
          kind: 'speech',
          prompt: trimmed,
          speed: speed.value,
          style: voiceCategory.value,
          ...(speechTone.value !== 'auto' ? { tone: speechTone.value } : {})
        },
        CANDIDATE_COUNT,
        controller.signal,
        (index, sample) => {
          if (controller.signal.aborted) return
          speechResults.value[index] = markRaw(sample)
        },
        { demo: shouldUseSoundDemo(props.project) }
      )
    } catch (error) {
      if (controller.signal.aborted) return
      speechResults.value = []
      speechSelected.value = null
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
    const index = activeSelected.value
    if (sample == null || index == null) return

    stopPlayback()
    const name = ensureValidSoundName(adoptSoundName(index), props.project)
    const ext = sample.blob.type === 'audio/mpeg' ? 'mp3' : 'wav'
    const file = fromBlob(`${name}.${ext}`, sample.blob)
    const sound = await Sound.create(name, file)

    abortActiveWork()
    emit('resolved', sound)
  },
  { zh: '创建声音失败', en: 'Failed to create sound' }
)

const close = useMessageHandle(
  async () => {
    if (adopting.value) return
    stopPlayback()

    const hasUnsavedWork =
      soundEnriching.value ||
      soundGenerating.value ||
      speechGenerating.value ||
      soundResults.value.length > 0 ||
      speechResults.value.length > 0 ||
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
              :disabled="adopting"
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
              :disabled="adopting"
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
                <SoundTypeSelector
                  :value="soundType"
                  :disabled="activeInputDisabled || soundEnriching"
                  @update:value="handleUpdateSoundType"
                />
                <SoundDurationSelector
                  v-model:value="soundDuration"
                  :sound-type="soundType"
                  :disabled="activeInputDisabled || soundEnriching"
                />
              </template>
              <template v-else>
                <SpeechVoiceSelector v-model:value="voiceCategory" :disabled="activeInputDisabled" />
                <SpeechToneSelector v-model:value="speechTone" :disabled="activeInputDisabled" />
                <SpeechSpeedSelector v-model:value="speed" :disabled="activeInputDisabled" />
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
                  speechResults.length > 0 && !speechGenerating
                    ? $t({ zh: '重新生成', en: 'Regenerate' })
                    : $t({ zh: '生成', en: 'Generate' })
                }}
              </UIButton>
            </template>
          </SettingsInput>

          <div
            v-if="speechSuggestion != null"
            v-radar="{ name: 'speech-mode-suggestion', desc: 'Suggestion to switch to character voiceover mode' }"
            class="w-full flex items-center justify-between gap-3 rounded-lg border border-primary-300 bg-primary-100 px-3.5 py-2 text-xs text-grey-900"
            role="status"
          >
            <span class="min-w-0 leading-5">
              {{
                $t({
                  zh: '看起来你想为角色配音，切换后可选人声与语气直接朗读。',
                  en: 'Looks like character dialogue. Switch to Voiceover to pick a voice and tone and speak it directly.'
                })
              }}
            </span>
            <div class="flex flex-none items-center gap-1.5">
              <button
                v-radar="{ name: 'switch-to-speech', desc: 'Switch to character voiceover mode with extracted lines' }"
                type="button"
                class="h-6 rounded-md border-none bg-primary-main px-2.5 text-xs font-medium text-grey-100 cursor-pointer transition-colors hover:bg-primary-400 active:bg-primary-600"
                @click="handleAcceptSpeechSuggestion"
              >
                {{ $t({ zh: '切换为角色配音', en: 'Switch to Voiceover' }) }}
              </button>
              <button
                v-radar="{ name: 'dismiss-speech-suggestion', desc: 'Dismiss voiceover mode suggestion' }"
                type="button"
                class="h-6 w-6 flex items-center justify-center rounded-md border-none bg-transparent text-grey-700 cursor-pointer transition-colors hover:bg-primary-200 hover:text-grey-900"
                @click="handleDismissSpeechSuggestion"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path
                    d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>

        <div class="min-h-42.5">
          <section
            v-if="activeResults.length > 0"
            v-radar="{
              name: isSpeechMode ? 'speech-selector' : 'sound-selector',
              desc: isSpeechMode
                ? 'Selector for choosing from synthesized voiceovers'
                : 'Selector for choosing from generated sounds'
            }"
            class="flex flex-col items-center gap-3"
          >
            <ul class="m-0 flex list-none flex-nowrap items-center content-center justify-center gap-2 p-0">
              <li v-for="(sample, index) in activeResults" :key="`${mode}-${index}`">
                <SoundTakeCard
                  :name="takeCardName(index)"
                  :sample="sample"
                  :active="activeSelected === index"
                  :playing="isTakePlaying(index)"
                  :progress="isTakePlaying(index) ? playingProgress : 0"
                  :disabled="adopting"
                  :play="() => playTake(index)"
                  @select="selectTake(index)"
                  @stop="stopPlayback"
                />
              </li>
            </ul>

            <p class="text-center text-xs text-hint-2">
              <template v-if="activeGenerating">
                <span role="status">
                  {{
                    isSpeechMode
                      ? $t({ zh: '正在生成角色配音...', en: 'Generating voiceovers...' })
                      : $t({ zh: '正在生成声音...', en: 'Generating sounds...' })
                  }}
                </span>
              </template>
              <template v-else>
                {{
                  isSpeechMode
                    ? $t({
                        zh: '选择你最喜欢的一个音色，或者重新生成。',
                        en: 'Select the voice you like the most, or generate new ones.'
                      })
                    : $t({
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
