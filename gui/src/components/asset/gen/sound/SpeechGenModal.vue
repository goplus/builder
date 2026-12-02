<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'

// Fixed order matches backend SpeechEmotionInstructions: Happy, Angry, Sad, Calm.
const SPEECH_EMOTION_LABELS: LocaleMessage[] = [
  { zh: '喜悦', en: 'Happy' },
  { zh: '愤怒', en: 'Angry' },
  { zh: '悲伤', en: 'Sad' },
  { zh: '平静', en: 'Calm' }
]

const CANDIDATE_COUNT = 4
</script>

<script setup lang="ts">
import { computed, markRaw, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { fromBlob } from '@/models/common/file'
import { ensureValidSoundName } from '@/models/spx/common/asset-name'
import type { SpxProject } from '@/models/spx/project'
import { Sound } from '@/models/spx/sound'
import { UIButton, UIModal, UIModalClose, useConfirmDialog } from '@/components/ui'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import leftBottomBgUrl from '../common/phase-settings-left-bottom-bg.png'
import rightTopBgUrl from '../common/phase-settings-right-top-bg.png'
import SoundTakeCard from './SoundTakeCard.vue'
import SpeechSpeedSelector, { DEFAULT_SPEECH_SPEED } from './SpeechSpeedSelector.vue'
import SpeechVoiceCascader, {
  DEFAULT_SPEECH_VOICE_CATEGORY,
  SPEECH_VOICES_BY_CATEGORY,
  type SpeechVoiceCategory
} from './SpeechVoiceCascader.vue'
import { derivePromptBaseName, useSoundPreviewPlayer } from './audio-preview'
import { generateSoundTakes, getVoicePreview, isSoundDemoProject, type Sample } from './samples'

const props = withDefaults(
  defineProps<{
    visible: boolean
    project?: SpxProject | null
  }>(),
  {
    project: null
  }
)

const emit = defineEmits<{
  resolved: [Sound]
  cancelled: []
}>()

const { t } = useI18n()
const confirm = useConfirmDialog()

const defaultVoice = SPEECH_VOICES_BY_CATEGORY[DEFAULT_SPEECH_VOICE_CATEGORY][0].value

const textPrompt = ref('')
const voiceCategory = ref<SpeechVoiceCategory>(DEFAULT_SPEECH_VOICE_CATEGORY)
const voice = ref<string>(defaultVoice)
const speed = ref<number>(DEFAULT_SPEECH_SPEED)
const generating = ref(false)
const results = ref<Array<Sample | null>>([])
const selected = ref<number | null>(null)

let generateController: AbortController | null = null

const selectedSample = computed(() => (selected.value == null ? null : results.value[selected.value] ?? null))

type PlayingKey = { source: 'take'; index: number } | { source: 'voice'; voiceId: string }

const { playing, playingProgress, startPlayback, stopPlayback } = useSoundPreviewPlayer<PlayingKey>()

function takeCardName(index: number) {
  return t(SPEECH_EMOTION_LABELS[index % SPEECH_EMOTION_LABELS.length])
}

function adoptSoundName(index: number) {
  const base = derivePromptBaseName(textPrompt.value, t({ zh: '语音合成', en: 'speech' }))
  const emotion = takeCardName(index)
  return `${base} ${emotion}`
}

function isTakePlaying(index: number) {
  return playing.value?.source === 'take' && playing.value.index === index
}

async function playTake(index: number) {
  const sample = results.value[index]
  if (sample == null) return
  await startPlayback(sample.blob, sample.seconds, { source: 'take', index })
}

async function playVoicePreview(voiceId: string) {
  const preview = await getVoicePreview(voiceId)
  await startPlayback(preview.blob, preview.seconds, { source: 'voice', voiceId })
}

function stopVoicePreview() {
  if (playing.value?.source === 'voice') {
    stopPlayback()
  }
}

function selectTake(index: number) {
  if (results.value[index] == null || adopting.value) return
  selected.value = index
}

function abortGeneration() {
  generateController?.abort()
  generateController = null
  generating.value = false
}

const generate = useMessageHandle(
  async () => {
    const trimmed = textPrompt.value.trim()
    if (trimmed === '' || adopting.value) return

    stopPlayback()
    abortGeneration()

    const controller = new AbortController()
    generateController = controller
    generating.value = true
    selected.value = null
    results.value = Array.from({ length: CANDIDATE_COUNT }, () => null)

    try {
      await generateSoundTakes(
        {
          kind: 'speech',
          prompt: trimmed,
          speed: speed.value,
          style: voice.value
        },
        CANDIDATE_COUNT,
        controller.signal,
        (index, sample) => {
          if (controller.signal.aborted) return
          results.value[index] = markRaw(sample)
        },
        { demo: isSoundDemoProject(props.project) }
      )
    } catch (error) {
      if (controller.signal.aborted) return
      results.value = []
      selected.value = null
      throw error
    } finally {
      if (generateController === controller) {
        generateController = null
        generating.value = false
      }
    }
  },
  { zh: '语音合成失败', en: 'Failed to synthesize speech' }
).fn

function handleInputKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    if (!generating.value && !adopting.value && textPrompt.value.trim() !== '') {
      generate()
    }
  }
}

const { fn: adopt, isLoading: adopting } = useMessageHandle(
  async () => {
    const sample = selectedSample.value
    const index = selected.value
    if (sample == null || index == null) return

    stopPlayback()
    const name = ensureValidSoundName(adoptSoundName(index), props.project)
    const ext = sample.blob.type === 'audio/mpeg' ? 'mp3' : 'wav'
    const file = fromBlob(`${name}.${ext}`, sample.blob)
    const sound = await Sound.create(name, file)

    abortGeneration()
    emit('resolved', sound)
  },
  { zh: '创建声音失败', en: 'Failed to create sound' }
)

const close = useMessageHandle(
  async () => {
    if (adopting.value) return
    stopPlayback()

    const hasUnsavedWork =
      generating.value ||
      results.value.length > 0 ||
      textPrompt.value.trim() !== '' ||
      voiceCategory.value !== DEFAULT_SPEECH_VOICE_CATEGORY ||
      voice.value !== defaultVoice ||
      speed.value !== DEFAULT_SPEECH_SPEED
    if (hasUnsavedWork) {
      await confirm({
        title: t({ zh: '退出语音合成？', en: 'Exit text to speech?' }),
        content: t({
          zh: '退出后，这次输入的台词、设置和已合成的语音都不会保存。',
          en: "If you exit, your lines, settings, and any speech generated here won't be saved."
        }),
        confirmText: t({ zh: '退出', en: 'Exit' })
      })
    }

    abortGeneration()
    emit('cancelled')
  },
  { zh: '关闭窗口失败', en: 'Failed to close the window' }
).fn

onBeforeUnmount(() => {
  abortGeneration()
})

const bodyRef = ref<HTMLElement | null>(null)

watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return
    await nextTick()
    const textarea = bodyRef.value?.querySelector('textarea')
    if (textarea instanceof HTMLTextAreaElement) {
      textarea.focus({ preventScroll: true })
    }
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
    :radar="{ name: 'speech-synthesis-modal', desc: 'Modal for speech synthesis' }"
    aria-labelledby="speech-synthesis-title"
    mask-closable
    @update:visible="close"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 id="speech-synthesis-title" class="text-xl text-title">
        {{ $t({ zh: '语音合成', en: 'Text to Speech' }) }}
      </h2>
      <UIModalClose class="close" @click="close" />
    </header>

    <main
      ref="bodyRef"
      v-radar="{ name: 'speech-synthesis', desc: 'Interface for synthesizing and selecting voiceovers' }"
      class="speech-gen-body flex-[1_1_0] min-h-0 flex flex-col items-stretch"
      :style="backdropStyle"
      @keydown="handleInputKeydown"
    >
      <LayoutWithPreview :has-preview="false">
        <SettingsInput
          v-model:description="textPrompt"
          :placeholder="$t({ zh: '请输入要合成语音的台词内容', en: 'Please enter lines to synthesize' })"
          :enrichable="false"
          :disabled="generating || adopting"
        >
          <template #extra>
            <SpeechVoiceCascader
              v-model:category="voiceCategory"
              v-model:voice="voice"
              :playing-voice="playing?.source === 'voice' ? playing.voiceId : null"
              :playing-progress="playing?.source === 'voice' ? playingProgress : 0"
              :play-voice="playVoicePreview"
              @stop-preview="stopVoicePreview"
            />
            <SpeechSpeedSelector v-model:value="speed" />
          </template>
          <template #submit>
            <UIButton
              v-radar="{ name: 'submit', desc: 'Click to synthesize speech' }"
              type="primary"
              :loading="generating"
              :disabled="adopting || textPrompt.trim() === ''"
              @click="generate"
            >
              {{
                results.length > 0 && !generating
                  ? $t({ zh: '重新生成', en: 'Regenerate' })
                  : $t({ zh: '生成', en: 'Generate' })
              }}
            </UIButton>
          </template>
        </SettingsInput>

        <div class="min-h-42.5">
          <section
            v-if="results.length > 0"
            v-radar="{ name: 'speech-selector', desc: 'Selector for choosing from synthesized voiceovers' }"
            class="flex flex-col items-center gap-3"
          >
            <ul class="m-0 flex list-none flex-nowrap items-center content-center justify-center gap-2 p-0">
              <li v-for="(sample, index) in results" :key="index">
                <SoundTakeCard
                  :name="takeCardName(index)"
                  :sample="sample"
                  :active="selected === index"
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
              <template v-if="generating">
                <span role="status">{{ $t({ zh: '正在合成语音...', en: 'Synthesizing speech...' }) }}</span>
              </template>
              <template v-else>
                {{
                  $t({
                    zh: '选择你最喜欢的一段语音，或者重新生成。',
                    en: 'Select the voiceover you like the most, or generate new ones.'
                  })
                }}
              </template>
            </p>
          </section>
        </div>
      </LayoutWithPreview>

      <footer class="w-full flex-none flex items-center justify-end gap-4 px-6 py-5">
        <UIButton
          v-radar="{ name: 'use', desc: 'Use the selected speech in the project' }"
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
.speech-gen-body {
  background-position:
    left bottom,
    right -50px;
  background-repeat: no-repeat, no-repeat;
  background-size:
    520px auto,
    180px auto;
}
</style>
