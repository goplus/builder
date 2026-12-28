<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'
import type { PhaseState } from '@/models/game/gen/common'
import type { SoundGenMode } from '@/models/game/gen/sound-gen'
import type { Type as IconType } from '@/components/ui/icons/UIIcon.vue'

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

const SUBMIT_ACTION_NAMES: Record<SoundGenMode, LocaleMessage> = {
  sound: { zh: '生成声音', en: 'Generate sound' },
  speech: { zh: '生成角色配音', en: 'Generate voiceover' }
}

function getSubmitText(state: PhaseState<unknown>): LocaleMessage {
  return state.status === 'initial' ? { zh: '生成', en: 'Generate' } : { zh: '重新生成', en: 'Regenerate' }
}
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useEnsureSignedIn } from '@/utils/user'
import { AssetType } from '@/apis/asset'
import { enrichSoundSettings } from '@/apis/aigc'
import { asset2Sound } from '@/models/game/common/asset'
import { getProjectSettings, initialPhaseState } from '@/models/game/gen/common'
import {
  maxSoundDescriptionLength,
  maxSpeechTextLength,
  toSoundGenSettings,
  type SoundGen,
  type SoundGenSubmitInput,
  type SoundSettingsState
} from '@/models/game/gen/sound-gen'
import type { Sound } from '@/models/game/sound'
import { UIButton, UIButtonGroup, UIButtonGroupItem, UIIcon } from '@/components/ui'
import SoundItem from '@/components/asset/library/SoundItem.vue'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import AssetSuggestions from '../common/AssetSuggestions.vue'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import GenMinimizeButton from '../common/GenMinimizeButton.vue'
import GenResultSelector from '../common/GenResultSelector.vue'
import GenStateFailed from '../common/GenStateFailed.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import { useAssetSuggestions } from '../common/use-asset-suggestions'
import { applyEnrichedSoundSettings, updateSoundDraft, useSoundDraft, useSpeechDraft } from './draft'
import {
  DEFAULT_SOUND_TITLES,
  SOUND_CATEGORY_OPTIONS,
  SPEECH_SPEED_OPTIONS,
  SPEECH_TONE_OPTIONS,
  findSpeechVoice,
  getSoundDurationOptions
} from './options'
import SoundOptionSelector from './SoundOptionSelector.vue'
import SoundTakeCard from './SoundTakeCard.vue'
import SpeechResultCard from './SpeechResultCard.vue'
import SpeechVoiceSelector from './SpeechVoiceSelector.vue'

const props = withDefaults(
  defineProps<{
    gen: SoundGen
    librarySearchEnabled?: boolean
    /** Whether the generation goes on in the project after its modal is closed. */
    collapsible?: boolean
  }>(),
  {
    librarySearchEnabled: false,
    collapsible: false
  }
)

const emit = defineEmits<{
  resolved: [Sound]
  collapse: []
}>()

const i18n = useI18n()
const { t } = i18n
const ensureSignedIn = useEnsureSignedIn()
const { project, genState, history } = useGameEditorState()

/** Mode that the state of the generation is about, ahead of `gen.mode` until a submission succeeds. */
const stateMode = computed(() => genState.getSoundMode(props.gen))
/** Mode of the settings on view, which the generation takes on only once it has results for it. */
const mode = ref(stateMode.value)
watch(stateMode, (value) => (mode.value = value))

const soundInputRef = ref<InstanceType<typeof EnrichableSettingsInput> | null>(null)
const speechInputRef = ref<InstanceType<typeof SettingsInput> | null>(null)

function focusInput() {
  if (mode.value === 'speech') speechInputRef.value?.focus()
  else soundInputRef.value?.focus()
}

onMounted(() => {
  focusInput()
})

const soundDraft = useSoundDraft(() => props.gen)
const speechDraft = useSpeechDraft(() => props.gen)

const generateState = computed(() =>
  mode.value === stateMode.value ? genState.getGenerateState(props.gen) : initialPhaseState
)
const generating = computed(() => generateState.value.status === 'running')
const back = computed(() => {
  if (mode.value !== stateMode.value || !genState.canGoPreviousVersion(props.gen)) return null
  return () => genState.previousVersion(props.gen)
})

const soundIndex = computed(() => props.gen.soundVersions.current?.soundIndex ?? null)
const selectedFile = computed(() => {
  const index = mode.value === 'speech' ? 0 : soundIndex.value
  return index == null ? null : generateState.value.result?.[index] ?? null
})

const durationOptions = computed(() => getSoundDurationOptions(soundDraft.value.category))

const isLibrarySearchEnabled = computed(
  () =>
    props.librarySearchEnabled &&
    mode.value === 'sound' &&
    props.gen.soundVersions.current == null &&
    generateState.value.status === 'initial'
)

const {
  keyword: suggestionKeyword,
  suggestions: librarySuggestions,
  isLoading: isSuggestionsLoading,
  selected: selectedLibraryAsset,
  toggle: toggleSelectedLibraryAsset
} = useAssetSuggestions(AssetType.Sound, () => soundDraft.value.description, isLibrarySearchEnabled)

const resultTitle = computed(() => {
  const defaultTitle = t(DEFAULT_SOUND_TITLES[mode.value])
  return mode.value === props.gen.mode ? props.gen.getTitle(defaultTitle) : defaultTitle
})

function finishGenerated() {
  if (selectedFile.value == null) throw new Error('sound file expected')
  const voice = props.gen.mode === 'speech' ? props.gen.speechVersions.current?.settings.voice : null
  const nameBase = voice != null ? `${resultTitle.value} ${t(findSpeechVoice(voice).label)}` : resultTitle.value
  return props.gen.finish(nameBase, selectedFile.value)
}

const { fn: adopt, isLoading: adopting } = useMessageHandle(
  async () => {
    const asset = selectedLibraryAsset.value
    const sound = asset != null ? await asset2Sound(asset) : await finishGenerated()
    emit('resolved', sound)
  },
  { zh: '采用声音失败', en: 'Failed to use sound' }
)

const inputDisabled = computed(() => generating.value || adopting.value)
const speechSubmitDisabled = computed(() => inputDisabled.value || speechDraft.value.text.trim() === '')

async function handleSelectMode(value: string) {
  const { gen } = props
  const nextMode = value as SoundGenMode
  const versions = nextMode === 'speech' ? gen.speechVersions : gen.soundVersions
  if (nextMode !== stateMode.value && versions.current != null) {
    // The failure of the other mode would otherwise stand in for these results.
    genState.dismissStartFailure(gen)
    gen.setMode(nextMode)
  }
  mode.value = nextMode
  // Wait for the switched mode's input component to mount before focusing its textarea.
  await nextTick()
  focusInput()
}

function getSoundSettings(): SoundSettingsState {
  const { name, description, category, duration } = soundDraft.value
  return { name: name.trim(), description: description.trim(), category, duration }
}

const { fn: handleEnrich, isLoading: soundEnriching } = useMessageHandle(
  async () => {
    const draft = soundDraft.value
    await ensureSignedIn()
    const settings = toSoundGenSettings(getSoundSettings())
    applyEnrichedSoundSettings(
      draft,
      await enrichSoundSettings(settings.description, settings, getProjectSettings(project), i18n.lang.value)
    )
  },
  { zh: '丰富声音细节失败', en: 'Failed to enrich sound details' }
)

const soundSubmitDisabled = computed(
  () => inputDisabled.value || soundEnriching.value || soundDraft.value.description.trim() === ''
)

function getSubmitInput(): SoundGenSubmitInput {
  if (mode.value === 'speech') {
    const { text, ...settings } = speechDraft.value
    return { mode: 'speech', settings: { ...settings, text: text.trim() } }
  }
  return { mode: 'sound', settings: getSoundSettings() }
}

const handleSubmit = useMessageHandle(
  async () => {
    const { gen } = props
    await ensureSignedIn()
    try {
      const input = getSubmitInput()
      await genState.startGenerate(gen, input, (commit) =>
        history.doAction({ name: SUBMIT_ACTION_NAMES[input.mode] }, () => {
          commit()
          if (!project.soundGens.some((g) => g.id === gen.id)) project.addSoundGen(gen)
        })
      )
    } catch (err) {
      // Inline failure state is already rendered by `generateState`.
      if (err instanceof Cancelled || genState.getGenerateState(gen).status === 'failed') return
      throw err
    }
  },
  { zh: '生成声音失败', en: 'Failed to generate sound' }
).fn
</script>

<template>
  <main
    v-radar="{ name: 'sound-generation', desc: 'Interface for generating and selecting sounds or voiceovers' }"
    class="sound-gen h-full flex flex-col items-stretch"
  >
    <LayoutWithPreview :has-preview="false">
      <div class="flex flex-col items-center gap-3">
        <UIButtonGroup
          v-radar="{ name: 'sound-gen-mode', desc: 'Switch between Sound & Music and Voiceover generation modes' }"
          variant="secondary"
          type="text"
          :value="mode"
          :inert="inputDisabled"
          class="h-10 items-center p-1 select-none"
          :class="{ 'opacity-60': inputDisabled }"
          @update:value="handleSelectMode"
        >
          <UIButtonGroupItem
            v-for="tab in MODE_TABS"
            :key="tab.value"
            v-radar="tab.radar"
            :value="tab.value"
            class="h-8 gap-1.5 px-4 text-sm font-medium"
          >
            <UIIcon :type="tab.icon" class="h-4 w-4 flex-none" />
            <span>{{ $t(tab.label) }}</span>
          </UIButtonGroupItem>
        </UIButtonGroup>

        <div v-if="mode === 'sound'" class="flex w-full flex-col gap-6">
          <EnrichableSettingsInput
            ref="soundInputRef"
            v-radar="{
              name: 'sound-generation-settings',
              desc: 'Enter a sound description, or enrich details to generate sounds'
            }"
            :description="soundDraft.description"
            :placeholder="
              $t({
                zh: '描述你想生成的音效或配乐，例如：清脆的魔法跳跃声、欢快的森林背景乐',
                en: 'Describe the sound effect or music, e.g. crisp magic jump sound, upbeat forest BGM'
              })
            "
            :maxlength="maxSoundDescriptionLength"
            :enriching="soundEnriching"
            :disabled="inputDisabled"
            @update:description="updateSoundDraft(soundDraft, { description: $event })"
            @enrich="handleEnrich"
          >
            <template #extra>
              <SoundOptionSelector
                :value="soundDraft.category"
                :options="SOUND_CATEGORY_OPTIONS"
                :label="{ zh: '类型', en: 'Type' }"
                :menu-title="{ zh: '声音类型', en: 'Sound type' }"
                radar-prefix="sound-type"
                @update:value="updateSoundDraft(soundDraft, { category: $event })"
              />
              <SoundOptionSelector
                :value="soundDraft.duration"
                :options="durationOptions"
                :label="{ zh: '时长', en: 'Duration' }"
                radar-prefix="sound-duration"
                @update:value="updateSoundDraft(soundDraft, { duration: $event })"
              />
            </template>

            <template #submit>
              <EnrichableSubmitButton
                :radar="{ name: 'submit', desc: 'Click to generate sounds' }"
                :enriched="soundDraft.enriched"
                :enriching="soundEnriching"
                :disabled="soundSubmitDisabled"
                :loading="generating"
                @enrich="handleEnrich"
                @submit="handleSubmit"
              >
                {{ $t(getSubmitText(generateState)) }}
              </EnrichableSubmitButton>
            </template>
          </EnrichableSettingsInput>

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

            <GenResultSelector
              v-else
              :state="generateState"
              :selected="soundIndex"
              :disabled="adopting"
              :back="back"
              @select="gen.setSoundIndex($event)"
            >
              <template #loading-item>
                <SoundTakeCard loading />
              </template>
              <template #item="{ file, index, active, onClick }">
                <SoundTakeCard
                  :name="`${resultTitle} ${index + 1}`"
                  :file="file"
                  :active="active"
                  :disabled="adopting"
                  @select="onClick"
                />
              </template>
              <template #tip>
                <span v-if="generateState.status === 'running'" role="status">
                  {{ $t({ zh: '正在生成声音...', en: 'Generating sounds...' }) }}
                </span>
                <template v-else-if="generateState.status === 'finished'">
                  {{
                    $t({
                      zh: '选择你最喜欢的一个声音，或者重新生成。',
                      en: 'Select the sound you like the most, or generate new ones.'
                    })
                  }}
                </template>
              </template>
            </GenResultSelector>
          </div>
        </div>

        <div v-else class="flex w-full flex-col gap-6">
          <SettingsInput
            ref="speechInputRef"
            v-radar="{
              name: 'speech-synthesis-settings',
              desc: 'Enter character lines and choose voice, tone, and speed to synthesize voiceover'
            }"
            :value="speechDraft.text"
            :placeholder="
              $t({
                zh: '输入角色要说的话，例如：出发吧，一起去森林探险！',
                en: 'Enter lines for the character to say, e.g. Let’s go explore the forest!'
              })
            "
            :maxlength="maxSpeechTextLength"
            :disabled="inputDisabled"
            :textarea-radar="{ name: 'speech-text', desc: 'Dialogue input field for voiceover' }"
            @update:value="Object.assign(speechDraft, { text: $event })"
          >
            <template #extra>
              <SpeechVoiceSelector
                :voice="speechDraft.voice"
                @update:voice="Object.assign(speechDraft, { voice: $event })"
              />
              <SoundOptionSelector
                :value="speechDraft.tone"
                :options="SPEECH_TONE_OPTIONS"
                :label="{ zh: '语气', en: 'Tone' }"
                radar-prefix="tone"
                @update:value="Object.assign(speechDraft, { tone: $event })"
              />
              <SoundOptionSelector
                :value="speechDraft.speed"
                :options="SPEECH_SPEED_OPTIONS"
                :label="{ zh: '语速', en: 'Speed' }"
                radar-prefix="speed"
                @update:value="Object.assign(speechDraft, { speed: $event })"
              />
            </template>

            <template #submit>
              <UIButton
                v-radar="{ name: 'submit', desc: 'Click to synthesize voiceover' }"
                type="primary"
                :disabled="speechSubmitDisabled"
                :loading="generating"
                @click="handleSubmit"
              >
                {{ $t(getSubmitText(generateState)) }}
              </UIButton>
            </template>
          </SettingsInput>

          <div class="min-h-42.5">
            <section
              v-if="generateState.status !== 'initial'"
              v-radar="{ name: 'speech-result', desc: 'Synthesized voiceover audio track' }"
              class="flex flex-col items-center gap-3"
            >
              <GenStateFailed v-if="generateState.status === 'failed'" :state-failed="generateState" :back="back" />
              <template v-else>
                <SpeechResultCard :name="resultTitle" :file="selectedFile" :loading="generating" :disabled="adopting" />
                <p class="text-center text-xs text-hint-2">
                  <span v-if="generateState.status === 'running'" role="status">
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
              </template>
            </section>
          </div>
        </div>
      </div>
    </LayoutWithPreview>

    <footer class="w-full flex-none flex items-center justify-end gap-4 px-6 py-5">
      <GenMinimizeButton v-if="collapsible" @click="emit('collapse')" />
      <UIButton
        v-radar="{ name: 'use', desc: 'Use the selected sound in the project' }"
        type="primary"
        size="large"
        :loading="adopting"
        :disabled="selectedLibraryAsset == null && selectedFile == null"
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
