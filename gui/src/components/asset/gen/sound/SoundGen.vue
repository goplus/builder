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
import { computed, nextTick, onMounted, ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useEnsureSignedIn } from '@/utils/user'
import { AssetType } from '@/apis/asset'
import { asset2Sound } from '@/models/game/common/asset'
import { maxSoundDescriptionLength, maxSpeechTextLength, type SoundGen } from '@/models/game/gen/sound-gen'
import type { Sound } from '@/models/game/sound'
import { UIButton, UIButtonGroup, UIButtonGroupItem, UIIcon } from '@/components/ui'
import SoundItem from '@/components/asset/library/SoundItem.vue'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import AssetSuggestions from '../common/AssetSuggestions.vue'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import GenResultSelector from '../common/GenResultSelector.vue'
import GenStateFailed from '../common/GenStateFailed.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import { useAssetSuggestions } from '../common/use-asset-suggestions'
import {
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
  }>(),
  {
    librarySearchEnabled: false
  }
)

const emit = defineEmits<{
  resolved: [Sound]
}>()

const i18n = useI18n()
const { t } = i18n
const ensureSignedIn = useEnsureSignedIn()
const { project } = useGameEditorState()

const soundInputRef = ref<InstanceType<typeof EnrichableSettingsInput> | null>(null)
const speechInputRef = ref<InstanceType<typeof SettingsInput> | null>(null)

function focusInput() {
  if (props.gen.mode === 'speech') speechInputRef.value?.focus()
  else soundInputRef.value?.focus()
}

onMounted(() => {
  focusInput()
})

const soundEnriching = computed(() => props.gen.soundEnrichState.status === 'running')
const soundEnriched = computed(() => props.gen.soundEnrichState.status === 'finished')
const soundGenerating = computed(() => props.gen.soundGenState.status === 'running')
const speechGenerating = computed(() => props.gen.speechGenState.status === 'running')

const durationOptions = computed(() => getSoundDurationOptions(props.gen.soundSettings.category))

const isLibrarySearchEnabled = computed(
  () => props.librarySearchEnabled && props.gen.mode === 'sound' && props.gen.soundGenState.status === 'initial'
)

const {
  keyword: suggestionKeyword,
  suggestions: librarySuggestions,
  isLoading: isSuggestionsLoading,
  selected: selectedLibraryAsset,
  toggle: toggleSelectedLibraryAsset
} = useAssetSuggestions(AssetType.Sound, () => props.gen.soundSettings.description, isLibrarySearchEnabled)

const soundResultTitle = computed(() => props.gen.getSoundTitle(t({ zh: '声音', en: 'sound' })))
const speechResultTitle = computed(() => props.gen.getSpeechTitle(t({ zh: '角色配音', en: 'voiceover' })))

function finishGenerated() {
  const nameBase =
    props.gen.mode === 'speech'
      ? `${speechResultTitle.value} ${t(findSpeechVoice(props.gen.speechSnapshot?.voice ?? props.gen.speechSettings.voice).label)}`
      : soundResultTitle.value
  return props.gen.finish(nameBase)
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
const soundSubmitDisabled = computed(
  () => soundInputDisabled.value || soundEnriching.value || props.gen.soundSettings.description.trim() === ''
)
const speechSubmitDisabled = computed(() => speechInputDisabled.value || props.gen.speechSettings.text.trim() === '')

async function handleSelectMode(nextMode: string) {
  props.gen.setMode(nextMode as SoundGenMode)
  // Wait for the switched mode's input component to mount before focusing its textarea.
  await nextTick()
  focusInput()
}

const handleEnrich = useMessageHandle(
  async () => {
    await ensureSignedIn()
    await props.gen.enrichSound(project, i18n.lang.value)
  },
  { zh: '丰富声音细节失败', en: 'Failed to enrich sound details' }
).fn

function useGenerate(
  generate: () => Promise<unknown>,
  getState: () => PhaseState<unknown>,
  failureMessage: LocaleMessage
) {
  return useMessageHandle(async () => {
    await ensureSignedIn()
    try {
      await generate()
    } catch (err) {
      // The first failure is already rendered inline by the generation state.
      if (getState().status === 'failed') return
      throw err
    }
  }, failureMessage).fn
}

const generateSound = useGenerate(
  () => props.gen.genSounds(),
  () => props.gen.soundGenState,
  { zh: '生成声音失败', en: 'Failed to generate sounds' }
)
const generateSpeech = useGenerate(
  () => props.gen.genSpeech(),
  () => props.gen.speechGenState,
  { zh: '生成角色配音失败', en: 'Failed to generate voiceover' }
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
          :value="gen.mode"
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

        <div v-if="gen.mode === 'sound'" class="flex w-full flex-col gap-6">
          <EnrichableSettingsInput
            ref="soundInputRef"
            v-radar="{
              name: 'sound-generation-settings',
              desc: 'Enter a sound description, or enrich details to generate sounds'
            }"
            :description="gen.soundSettings.description"
            :placeholder="
              $t({
                zh: '描述你想生成的音效或配乐，例如：清脆的魔法跳跃声、欢快的森林背景乐',
                en: 'Describe the sound effect or music, e.g. crisp magic jump sound, upbeat forest BGM'
              })
            "
            :maxlength="maxSoundDescriptionLength"
            :enriching="soundEnriching"
            :disabled="soundInputDisabled"
            @update:description="gen.setSoundSettings({ description: $event })"
            @enrich="handleEnrich"
          >
            <template #extra>
              <SoundOptionSelector
                :value="gen.soundSettings.category"
                :options="SOUND_CATEGORY_OPTIONS"
                :label="{ zh: '类型', en: 'Type' }"
                :menu-title="{ zh: '声音类型', en: 'Sound type' }"
                radar-prefix="sound-type"
                @update:value="gen.setSoundSettings({ category: $event })"
              />
              <SoundOptionSelector
                :value="gen.soundSettings.duration"
                :options="durationOptions"
                :label="{ zh: '时长', en: 'Duration' }"
                radar-prefix="sound-duration"
                @update:value="gen.setSoundSettings({ duration: $event })"
              />
            </template>

            <template #submit>
              <EnrichableSubmitButton
                :radar="{ name: 'submit', desc: 'Click to generate sounds' }"
                :enriched="soundEnriched"
                :enriching="soundEnriching"
                :disabled="soundSubmitDisabled"
                :loading="soundGenerating"
                @enrich="handleEnrich"
                @submit="generateSound"
              >
                {{ $t(getSubmitText(gen.soundGenState)) }}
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
              :state="gen.soundGenState"
              :selected="gen.soundIndex"
              :disabled="adopting"
              @select="gen.setSoundIndex($event)"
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
                <span v-if="gen.soundGenState.status === 'running'" role="status">
                  {{ $t({ zh: '正在生成声音...', en: 'Generating sounds...' }) }}
                </span>
                <template v-else-if="gen.soundGenState.status === 'finished'">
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
            :value="gen.speechSettings.text"
            :placeholder="
              $t({
                zh: '输入角色要说的话，例如：出发吧，一起去森林探险！',
                en: 'Enter lines for the character to say, e.g. Let’s go explore the forest!'
              })
            "
            :maxlength="maxSpeechTextLength"
            :disabled="speechInputDisabled"
            :textarea-radar="{ name: 'speech-text', desc: 'Dialogue input field for voiceover' }"
            @update:value="gen.setSpeechSettings({ text: $event })"
          >
            <template #extra>
              <SpeechVoiceSelector
                :voice="gen.speechSettings.voice"
                @update:voice="gen.setSpeechSettings({ voice: $event })"
              />
              <SoundOptionSelector
                :value="gen.speechSettings.tone"
                :options="SPEECH_TONE_OPTIONS"
                :label="{ zh: '语气', en: 'Tone' }"
                radar-prefix="tone"
                @update:value="gen.setSpeechSettings({ tone: $event })"
              />
              <SoundOptionSelector
                :value="gen.speechSettings.speed"
                :options="SPEECH_SPEED_OPTIONS"
                :label="{ zh: '语速', en: 'Speed' }"
                radar-prefix="speed"
                @update:value="gen.setSpeechSettings({ speed: $event })"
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
                {{ $t(getSubmitText(gen.speechGenState)) }}
              </UIButton>
            </template>
          </SettingsInput>

          <div class="min-h-42.5">
            <section
              v-if="gen.speechGenState.status !== 'initial'"
              v-radar="{ name: 'speech-result', desc: 'Synthesized voiceover audio track' }"
              class="flex flex-col items-center gap-3"
            >
              <GenStateFailed v-if="gen.speechGenState.status === 'failed'" :state-failed="gen.speechGenState" />
              <template v-else>
                <SpeechResultCard
                  :name="speechResultTitle"
                  :file="gen.speechFile"
                  :loading="speechGenerating"
                  :disabled="adopting"
                />
                <p class="text-center text-xs text-hint-2">
                  <span v-if="gen.speechGenState.status === 'running'" role="status">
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
      <UIButton
        v-radar="{ name: 'use', desc: 'Use the selected sound in the project' }"
        type="primary"
        size="large"
        :loading="adopting"
        :disabled="selectedLibraryAsset == null && gen.selectedFile == null"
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
