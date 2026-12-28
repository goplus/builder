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

function getSubmitText(state: PhaseState<unknown>): LocaleMessage {
  return state.status === 'initial' ? { zh: '生成', en: 'Generate' } : { zh: '重新生成', en: 'Regenerate' }
}
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useEnsureSignedIn } from '@/utils/user'
import { AssetType } from '@/apis/asset'
import { enrichSoundSettings } from '@/apis/aigc'
import { asset2Sound } from '@/models/game/common/asset'
import { getProjectSettings } from '@/models/game/gen/common'
import {
  maxSoundDescriptionLength,
  maxSpeechTextLength,
  toSoundGenSettings,
  type SoundGen,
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

const mode = ref(genState.getSoundMode(props.gen))

const soundInputRef = ref<InstanceType<typeof EnrichableSettingsInput> | null>(null)
const speechInputRef = ref<InstanceType<typeof SettingsInput> | null>(null)

function focusInput() {
  if (mode.value === 'speech') speechInputRef.value?.focus()
  else soundInputRef.value?.focus()
}

onMounted(() => {
  focusInput()
})

const soundDraft = useSoundDraft(() => props.gen.sound)
const speechDraft = useSpeechDraft(() => props.gen.speech)

const soundGenState = computed(() => genState.getGenerateState(props.gen.sound))
const speechGenState = computed(() => genState.getGenerateState(props.gen.speech))
const soundGenerating = computed(() => soundGenState.value.status === 'running')
const speechGenerating = computed(() => speechGenState.value.status === 'running')

const soundBack = computed(() =>
  genState.canGoPreviousVersion(props.gen.sound) ? () => genState.previousVersion(props.gen.sound) : null
)
const speechBack = computed(() =>
  genState.canGoPreviousVersion(props.gen.speech) ? () => genState.previousVersion(props.gen.speech) : null
)

const soundIndex = computed(() => props.gen.sound.versions.current?.soundIndex ?? null)
const soundFile = computed(() =>
  soundIndex.value == null ? null : soundGenState.value.result?.[soundIndex.value] ?? null
)
const speechFile = computed(() => speechGenState.value.result ?? null)
const selectedFile = computed(() => (mode.value === 'speech' ? speechFile.value : soundFile.value))

const durationOptions = computed(() => getSoundDurationOptions(soundDraft.value.category))

const isLibrarySearchEnabled = computed(
  () =>
    props.librarySearchEnabled &&
    mode.value === 'sound' &&
    props.gen.sound.versions.current == null &&
    soundGenState.value.status === 'initial'
)

const {
  keyword: suggestionKeyword,
  suggestions: librarySuggestions,
  isLoading: isSuggestionsLoading,
  selected: selectedLibraryAsset,
  toggle: toggleSelectedLibraryAsset
} = useAssetSuggestions(AssetType.Sound, () => soundDraft.value.description, isLibrarySearchEnabled)

const soundResultTitle = computed(() => props.gen.sound.getTitle(t(DEFAULT_SOUND_TITLES.sound)))
const speechResultTitle = computed(() => props.gen.speech.getTitle(t(DEFAULT_SOUND_TITLES.speech)))

function finishGenerated() {
  if (mode.value === 'speech') {
    if (speechFile.value == null) throw new Error('voiceover file expected')
    const voice = props.gen.speech.versions.current?.settings.voice
    const nameBase =
      voice != null ? `${speechResultTitle.value} ${t(findSpeechVoice(voice).label)}` : speechResultTitle.value
    return props.gen.speech.finish(nameBase, speechFile.value)
  }
  if (soundFile.value == null) throw new Error('sound file expected')
  return props.gen.sound.finish(soundResultTitle.value, soundFile.value)
}

const { fn: adopt, isLoading: adopting } = useMessageHandle(
  async () => {
    const asset = selectedLibraryAsset.value
    const sound = asset != null ? await asset2Sound(asset) : await finishGenerated()
    emit('resolved', sound)
  },
  { zh: '采用声音失败', en: 'Failed to use sound' }
)

const soundInputDisabled = computed(() => soundGenerating.value || adopting.value)
const speechInputDisabled = computed(() => speechGenerating.value || adopting.value)
const modeSwitchDisabled = computed(() => soundGenerating.value || speechGenerating.value || adopting.value)
const speechSubmitDisabled = computed(() => speechInputDisabled.value || speechDraft.value.text.trim() === '')

async function handleSelectMode(value: string) {
  mode.value = value as SoundGenMode
  genState.setSoundMode(props.gen, mode.value)
  // Wait for the switched mode's input component to mount before focusing its textarea.
  await nextTick()
  focusInput()
}

function getSoundSettings(): SoundSettingsState {
  const { name, description, category, duration } = soundDraft.value
  return { name: name.trim(), description: description.trim(), category, duration }
}

let enrichController: AbortController | null = null
function abortEnrich() {
  enrichController?.abort(new Cancelled('enrich cancelled'))
  enrichController = null
}
onScopeDispose(abortEnrich)
watch(() => props.gen.sound.currentTaskId, abortEnrich)

const { fn: handleEnrich, isLoading: soundEnriching } = useMessageHandle(
  async () => {
    const draft = soundDraft.value
    await ensureSignedIn()
    if (soundDraft.value !== draft) return
    abortEnrich()
    const controller = new AbortController()
    enrichController = controller
    try {
      const settings = toSoundGenSettings(getSoundSettings())
      const enriched = await enrichSoundSettings(
        settings.description,
        settings,
        getProjectSettings(project),
        i18n.lang.value,
        controller.signal
      )
      if (controller.signal.aborted) return
      applyEnrichedSoundSettings(draft, enriched)
    } catch (err) {
      if (controller.signal.aborted || err instanceof Cancelled) return
      throw err
    } finally {
      if (enrichController === controller) enrichController = null
    }
  },
  { zh: '丰富声音细节失败', en: 'Failed to enrich sound details' }
)

const soundSubmitDisabled = computed(
  () => soundInputDisabled.value || soundEnriching.value || soundDraft.value.description.trim() === ''
)

function useGenerate(
  actionName: LocaleMessage,
  failureMessage: LocaleMessage,
  start: (gen: SoundGen, runCommit: (commit: () => void) => Promise<void>) => Promise<void>,
  getState: (gen: SoundGen) => PhaseState<unknown>
) {
  return useMessageHandle(async () => {
    const { gen } = props
    await ensureSignedIn()
    try {
      await start(gen, (commit) =>
        history.doAction({ name: actionName }, () => {
          commit()
          if (!project.soundGens.some((g) => g.id === gen.id)) project.addSoundGen(gen)
        })
      )
    } catch (err) {
      // Inline failure state is already rendered by the generation state.
      if (err instanceof Cancelled || getState(gen).status === 'failed') return
      throw err
    }
  }, failureMessage).fn
}

const generateSound = useGenerate(
  { zh: '生成声音', en: 'Generate sound' },
  { zh: '生成声音失败', en: 'Failed to generate sounds' },
  (gen, runCommit) => genState.startGenerate(gen.sound, getSoundSettings(), runCommit),
  (gen) => genState.getGenerateState(gen.sound)
)
const generateSpeech = useGenerate(
  { zh: '生成角色配音', en: 'Generate voiceover' },
  { zh: '生成角色配音失败', en: 'Failed to generate voiceover' },
  (gen, runCommit) => {
    const { text, ...settings } = speechDraft.value
    return genState.startGenerate(gen.speech, { ...settings, text: text.trim() }, runCommit)
  },
  (gen) => genState.getGenerateState(gen.speech)
)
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
          :inert="modeSwitchDisabled"
          class="h-10 items-center p-1 select-none"
          :class="{ 'opacity-60': modeSwitchDisabled }"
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
            :disabled="soundInputDisabled"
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
                :loading="soundGenerating"
                @enrich="handleEnrich"
                @submit="generateSound"
              >
                {{ $t(getSubmitText(soundGenState)) }}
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
              :state="soundGenState"
              :selected="soundIndex"
              :disabled="adopting"
              :back="soundBack"
              @select="gen.sound.setSoundIndex($event)"
            >
              <template #loading-item>
                <SoundTakeCard loading />
              </template>
              <template #item="{ file, index, active, onClick }">
                <SoundTakeCard
                  :name="`${soundResultTitle} ${index + 1}`"
                  :file="file"
                  :active="active"
                  :disabled="adopting"
                  @select="onClick"
                />
              </template>
              <template #tip>
                <span v-if="soundGenState.status === 'running'" role="status">
                  {{ $t({ zh: '正在生成声音...', en: 'Generating sounds...' }) }}
                </span>
                <template v-else-if="soundGenState.status === 'finished'">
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
            :disabled="speechInputDisabled"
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
                :loading="speechGenerating"
                @click="generateSpeech"
              >
                {{ $t(getSubmitText(speechGenState)) }}
              </UIButton>
            </template>
          </SettingsInput>

          <div class="min-h-42.5">
            <section
              v-if="speechGenState.status !== 'initial'"
              v-radar="{ name: 'speech-result', desc: 'Synthesized voiceover audio track' }"
              class="flex flex-col items-center gap-3"
            >
              <GenStateFailed
                v-if="speechGenState.status === 'failed'"
                :state-failed="speechGenState"
                :back="speechBack"
              />
              <template v-else>
                <SpeechResultCard
                  :name="speechResultTitle"
                  :file="speechFile"
                  :loading="speechGenerating"
                  :disabled="adopting"
                />
                <p class="text-center text-xs text-hint-2">
                  <span v-if="speechGenState.status === 'running'" role="status">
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
