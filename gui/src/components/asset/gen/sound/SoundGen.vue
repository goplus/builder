<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'
import type { Type as IconType } from '@/components/ui/icons/UIIcon.vue'
import type { SoundGenMode } from '@/models/game/gen/sound-gen'

const MODE_TABS: Array<{
  value: SoundGenMode
  icon: IconType
  label: LocaleMessage
  radar: { name: string; desc: string }
}> = [
  {
    value: 'sound',
    icon: 'sound',
    label: { zh: '音效 / 音乐', en: 'Sound & Music' },
    radar: { name: 'mode-sound', desc: 'Generate sound effects or background music' }
  },
  {
    value: 'speech',
    icon: 'microphone',
    label: { zh: '角色配音', en: 'Voiceover' },
    radar: { name: 'mode-speech', desc: 'Synthesize character voiceover from lines' }
  }
]
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { stopCurrentPlayer } from '@/utils/player-registry'
import { AssetType } from '@/apis/asset'
import { asset2Sound } from '@/models/game/common/asset'
import { soundCandidateCount, type SoundGen } from '@/models/game/gen/sound-gen'
import type { GameProject } from '@/models/game/project'
import type { Sound } from '@/models/game/sound'
import { UIButton, UIIcon, useConfirmDialog } from '@/components/ui'
import SoundItem from '@/components/asset/library/SoundItem.vue'
import AssetSuggestions from '../common/AssetSuggestions.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import GenStateFailed from '../common/GenStateFailed.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import { humanizeTimeLeft } from '../common/time-left'
import { useAssetSuggestions } from '../common/use-asset-suggestions'
import {
  SOUND_CATEGORY_OPTIONS,
  SPEECH_SPEED_OPTIONS,
  SPEECH_TONE_OPTIONS,
  findSpeechVoiceActor,
  getSoundDurationOptions
} from './options'
import SoundOptionSelector from './SoundOptionSelector.vue'
import SoundTakeCard from './SoundTakeCard.vue'
import SpeechVoiceSelector from './SpeechVoiceSelector.vue'

const props = withDefaults(
  defineProps<{
    gen: SoundGen
    project: GameProject
    librarySearchEnabled?: boolean
  }>(),
  {
    librarySearchEnabled: true
  }
)

const emit = defineEmits<{
  resolved: [Sound]
}>()

const i18n = useI18n()
const { t } = i18n
const confirm = useConfirmDialog()

const settingsInputRef = ref<InstanceType<typeof SettingsInput> | null>(null)

function focusInput() {
  settingsInputRef.value?.focus()
}

onMounted(() => {
  focusInput()
})

const isSpeechMode = computed(() => props.gen.mode === 'speech')
const soundEnriching = computed(() => props.gen.soundEnrichState.status === 'running')
const soundEnriched = computed(() => props.gen.soundEnrichState.status === 'finished')
const soundGenerating = computed(() => props.gen.soundGenState.status === 'running')
const speechGenerating = computed(() => props.gen.speechGenState.status === 'running')

const activeDescription = computed(() =>
  isSpeechMode.value ? props.gen.speechSettings.text : props.gen.soundSettings.description
)
const activeGenerating = computed(() => (isSpeechMode.value ? speechGenerating.value : soundGenerating.value))
const durationOptions = computed(() => getSoundDurationOptions(props.gen.soundSettings.category))

const isLibrarySearchEnabled = computed(
  () => props.librarySearchEnabled && !isSpeechMode.value && props.gen.soundGenState.status === 'initial'
)

const {
  keyword: suggestionKeyword,
  suggestions: librarySuggestions,
  isLoading: isSuggestionsLoading,
  selected: selectedLibraryAsset,
  toggle: toggleSelectedLibraryAsset
} = useAssetSuggestions(AssetType.Sound, () => props.gen.soundSettings.description, isLibrarySearchEnabled)

const { fn: adopt, isLoading: adopting } = useMessageHandle(
  async () => {
    stopCurrentPlayer()
    const voiceId = props.gen.speechSnapshot?.voice ?? props.gen.speechSettings.voice
    const sound = await props.gen.finish({
      defaultSoundName: t({ zh: '声音', en: 'sound' }),
      defaultSpeechName: t({ zh: '角色配音', en: 'voiceover' }),
      voiceLabel: t(findSpeechVoiceActor(voiceId).label)
    })
    props.gen.cancel()
    emit('resolved', sound)
  },
  { zh: '创建声音失败', en: 'Failed to create sound' }
)

const { fn: adoptLibraryAsset, isLoading: adoptingLibraryAsset } = useMessageHandle(
  async () => {
    const asset = selectedLibraryAsset.value
    if (asset == null) throw new Error('no asset selected')
    stopCurrentPlayer()
    const sound = await asset2Sound(asset)
    props.gen.cancel()
    emit('resolved', sound)
  },
  { zh: '使用素材失败', en: 'Failed to use asset' }
)

const isBusyAdopting = computed(() => adopting.value || adoptingLibraryAsset.value)
const activeInputDisabled = computed(() => activeGenerating.value || isBusyAdopting.value)
const soundSubmitDisabled = computed(
  () =>
    soundGenerating.value ||
    isBusyAdopting.value ||
    soundEnriching.value ||
    props.gen.soundSettings.description.trim() === ''
)
const speechSubmitDisabled = computed(
  () => speechGenerating.value || isBusyAdopting.value || props.gen.speechSettings.text.trim() === ''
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

const handleSelectMode = useMessageHandle(
  async (nextMode: SoundGenMode) => {
    if (isBusyAdopting.value || props.gen.mode === nextMode) return

    const leavingSpeech = isSpeechMode.value
    if (props.gen.hasActiveOutputs) {
      stopCurrentPlayer()
      await confirm({
        title: t({ zh: '切换模式？', en: 'Switch mode?' }),
        content: activeGenerating.value
          ? t({
              zh: '切换后将中止当前生成，并清空本页的声音结果。',
              en: 'Switching modes will cancel the current generation and clear results on this tab.'
            })
          : t({
              zh: '切换后将清空当前已生成的声音。',
              en: 'Switching modes will clear the sounds generated on this tab.'
            }),
        confirmText: t({ zh: '切换', en: 'Switch' })
      })
      if (isBusyAdopting.value || props.gen.mode === nextMode) return
    }

    if (leavingSpeech) props.gen.clearSpeechOutputs()
    else props.gen.clearSoundOutputs()
    props.gen.setMode(nextMode)
    // Wait for the switched mode's controls to update before restoring focus to the textarea.
    await nextTick()
    focusInput()
  },
  { zh: '切换模式失败', en: 'Failed to switch mode' }
)

function handleUpdateDescription(nextValue: string) {
  if (isSpeechMode.value) {
    props.gen.setSpeechSettings({ text: nextValue })
    return
  }
  props.gen.setSoundSettings({ description: nextValue })
}

const handleEnrich = useMessageHandle(
  async () => {
    if (soundSubmitDisabled.value) return
    await props.gen.enrichSound(props.project, i18n.lang.value)
  },
  { zh: '丰富声音细节失败', en: 'Failed to enrich sound details' }
).fn

const generateSound = useMessageHandle(
  async () => {
    if (soundSubmitDisabled.value) return
    stopCurrentPlayer()
    try {
      await props.gen.genSounds(t({ zh: '声音', en: 'sound' }))
    } catch (err) {
      // Inline failure state is already rendered by `soundGenState` on first generation.
      if (err instanceof Cancelled || props.gen.soundGenState.status === 'failed') return
      throw err
    }
  },
  { zh: '生成声音失败', en: 'Failed to generate sounds' }
).fn

const generateSpeech = useMessageHandle(
  async () => {
    if (speechSubmitDisabled.value) return
    stopCurrentPlayer()
    try {
      await props.gen.genSpeech()
    } catch (err) {
      // Inline failure state is already rendered by `speechGenState` on first generation.
      if (err instanceof Cancelled || props.gen.speechGenState.status === 'failed') return
      throw err
    }
  },
  { zh: '生成角色配音失败', en: 'Failed to generate voiceover' }
).fn

function handleInputKeydown(event: KeyboardEvent) {
  if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return
  event.preventDefault()
  if (isSpeechMode.value) {
    if (!speechSubmitDisabled.value) generateSpeech()
    return
  }
  if (soundSubmitDisabled.value) return
  if (soundEnriched.value) generateSound()
  else handleEnrich()
}

const defaultSoundName = computed(() => t({ zh: '声音', en: 'sound' }))
const speechResultTitle = computed(() => props.gen.getSpeechTitle(t({ zh: '角色配音', en: 'voiceover' })))

const soundSubmitText = computed(() =>
  props.gen.soundGenState.status === 'initial' ? { zh: '生成', en: 'Generate' } : { zh: '重新生成', en: 'Regenerate' }
)

const speechSubmitText = computed(() =>
  props.gen.speechGenState.status === 'initial' ? { zh: '生成', en: 'Generate' } : { zh: '重新生成', en: 'Regenerate' }
)

defineExpose({
  isAdopting: isBusyAdopting
})
</script>

<template>
  <main
    v-radar="{ name: 'sound-generation', desc: 'Interface for generating and selecting sounds or voiceovers' }"
    class="sound-gen h-full flex flex-col items-stretch"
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
            v-for="tab in MODE_TABS"
            :key="tab.value"
            v-radar="tab.radar"
            type="button"
            role="tab"
            :aria-selected="gen.mode === tab.value"
            :disabled="isBusyAdopting || handleSelectMode.isLoading.value"
            class="h-8 flex items-center gap-1.5 rounded-md border-none px-4 text-sm font-medium transition-colors"
            :class="
              gen.mode === tab.value
                ? 'bg-grey-100 text-grey-1000 shadow-control cursor-default'
                : 'bg-transparent text-grey-800 hover:text-grey-1000 cursor-pointer'
            "
            @click="handleSelectMode.fn(tab.value)"
          >
            <UIIcon :type="tab.icon" class="h-4 w-4 flex-none" />
            <span>{{ $t(tab.label) }}</span>
          </button>
        </div>

        <SettingsInput
          ref="settingsInputRef"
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
                :value="gen.soundSettings.category"
                :options="SOUND_CATEGORY_OPTIONS"
                :label="{ zh: '类型', en: 'Type' }"
                :menu-title="{ zh: '声音类型', en: 'Sound type' }"
                radar-prefix="sound-type"
                :disabled="activeInputDisabled || soundEnriching"
                @update:value="gen.setSoundSettings({ category: $event })"
              />
              <SoundOptionSelector
                :value="gen.soundSettings.duration"
                :options="durationOptions"
                :label="{ zh: '时长', en: 'Duration' }"
                radar-prefix="sound-duration"
                :disabled="activeInputDisabled || soundEnriching"
                @update:value="gen.setSoundSettings({ duration: $event })"
              />
            </template>
            <template v-else>
              <SpeechVoiceSelector
                :voice="gen.speechSettings.voice"
                :disabled="activeInputDisabled"
                @update:voice="gen.setSpeechSettings({ voice: $event })"
              />
              <SoundOptionSelector
                :value="gen.speechSettings.tone"
                :options="SPEECH_TONE_OPTIONS"
                :label="{ zh: '语气', en: 'Tone' }"
                radar-prefix="tone"
                :disabled="activeInputDisabled"
                @update:value="gen.setSpeechSettings({ tone: $event })"
              />
              <SoundOptionSelector
                :value="gen.speechSettings.speed"
                :options="SPEECH_SPEED_OPTIONS"
                :label="{ zh: '语速', en: 'Speed' }"
                radar-prefix="speed"
                :disabled="activeInputDisabled"
                @update:value="gen.setSpeechSettings({ speed: $event })"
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
              {{ $t(soundSubmitText) }}
            </EnrichableSubmitButton>

            <UIButton
              v-else
              v-radar="{ name: 'submit', desc: 'Click to synthesize voiceover' }"
              type="primary"
              :disabled="speechSubmitDisabled"
              :loading="speechGenerating"
              @click="generateSpeech"
            >
              {{ $t(speechSubmitText) }}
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
          v-else-if="isSpeechMode && gen.speechGenState.status !== 'initial'"
          v-radar="{ name: 'speech-result', desc: 'Synthesized voiceover audio track' }"
          class="flex flex-col items-center gap-3"
        >
          <GenStateFailed v-if="gen.speechGenState.status === 'failed'" :state-failed="gen.speechGenState" />
          <template v-else>
            <SoundTakeCard
              :name="speechResultTitle"
              :file="gen.speechFile"
              :loading="speechGenerating"
              :selectable="false"
              :disabled="isBusyAdopting"
            />
            <p class="text-center text-xs text-hint-2">
              <span v-if="gen.speechGenState.status === 'running'" role="status">
                {{ $t({ zh: '正在合成角色配音...', en: 'Synthesizing voiceover...' }) }}
                <template v-if="gen.speechGenState.timeLeft != null">
                  {{ ' ' }}{{ $t(humanizeTimeLeft(gen.speechGenState.timeLeft)) }}
                </template>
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
          </template>
        </section>

        <section
          v-else-if="!isSpeechMode && gen.soundGenState.status !== 'initial'"
          v-radar="{ name: 'sound-selector', desc: 'Selector for choosing from generated sounds' }"
          class="flex flex-col items-center gap-3"
        >
          <GenStateFailed v-if="gen.soundGenState.status === 'failed'" :state-failed="gen.soundGenState" />
          <template v-else>
            <ul class="m-0 flex list-none flex-nowrap items-center content-center justify-center gap-2 p-0">
              <template v-if="gen.soundGenState.status === 'running'">
                <li v-for="idx in soundCandidateCount" :key="`loading-${idx}`">
                  <SoundTakeCard loading :selectable="false" />
                </li>
              </template>
              <template v-else>
                <li v-for="(file, index) in gen.soundFiles" :key="`sound-${index}`">
                  <SoundTakeCard
                    :name="gen.getSoundTakeName(index, defaultSoundName)"
                    :file="file"
                    :active="gen.soundIndex === index"
                    :disabled="isBusyAdopting"
                    @select="gen.setSoundIndex(index)"
                  />
                </li>
              </template>
            </ul>
            <p class="text-center text-xs text-hint-2">
              <span v-if="gen.soundGenState.status === 'running'" role="status">
                {{ $t({ zh: '正在生成声音...', en: 'Generating sounds...' }) }}
                <template v-if="gen.soundGenState.timeLeft != null">
                  {{ ' ' }}{{ $t(humanizeTimeLeft(gen.soundGenState.timeLeft)) }}
                </template>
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
          </template>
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
        :disabled="gen.selectedFile == null"
        @click="adopt"
      >
        {{ $t({ zh: '采用', en: 'Use' }) }}
      </UIButton>
    </footer>
  </main>
</template>

<style scoped>
.sound-gen {
  background-image: url('../common/phase-settings-left-bottom-bg.png'), url('../common/phase-settings-right-top-bg.png');
  background-position:
    left bottom,
    right -50px;
  background-repeat: no-repeat, no-repeat;
  background-size:
    520px auto,
    180px auto;
}
</style>
