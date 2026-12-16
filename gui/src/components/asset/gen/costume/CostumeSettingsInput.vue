<script lang="ts" setup>
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { useEnsureSignedIn } from '@/utils/user'
import type { GameProject } from '@/models/game/project'
import type { PhaseStartHook } from '@/models/game/gen/common'
import type { CostumeGen } from '@/models/game/gen/costume-gen'
import { UIButton } from '@/components/ui'
import SettingsInput from '../common/SettingsInput.vue'
import ReferenceImageInput from '../common/ReferenceImageInput.vue'
import ArtStyleInput from '../common/ArtStyleInput.vue'
import PerspectiveInput from '../common/PerspectiveInput.vue'
import FacingInput from './FacingInput.vue'

const props = withDefaults(
  defineProps<{
    gen: CostumeGen
    project: GameProject
    submitType?: 'primary' | 'secondary'
    onGenerateStart?: PhaseStartHook | null
  }>(),
  {
    submitType: 'primary',
    onGenerateStart: null
  }
)

const i18n = useI18n()
const ensureSignedIn = useEnsureSignedIn()
const readonly = computed(() => props.gen.result != null)
const handleEnrich = useMessageHandle(
  async () => {
    const gen = props.gen
    await ensureSignedIn()
    return gen.enrich(props.project, i18n.lang.value)
  },
  {
    en: 'Failed to enrich costume details',
    zh: '丰富造型细节失败'
  }
).fn
const handleGenerate = useMessageHandle(
  async () => {
    const gen = props.gen
    await ensureSignedIn()
    try {
      await gen.generate({ onStart: props.onGenerateStart })
    } catch (err) {
      // `gen.generateState` already renders an inline failure state.
      if (gen.generateState.status === 'failed') return
      throw err
    }
  },
  {
    en: 'Failed to generate costume',
    zh: '生成造型失败'
  }
).fn
const isGenerating = computed(() => props.gen.generateState.status === 'running')
const isFinishing = computed(() => props.gen.finishState.status === 'running')
const disabled = computed(() => isGenerating.value || isFinishing.value)
const buttonDisabled = computed(
  () => props.gen.enrichState.status === 'running' || isFinishing.value || props.gen.settings.description === ''
)
const submitText = computed(() => {
  if (props.gen.generateState.status === 'initial') return { en: 'Generate', zh: '生成' }
  return { en: 'Regenerate', zh: '重新生成' }
})
</script>

<template>
  <SettingsInput
    v-radar="{
      name: 'costume-generation-settings',
      desc: 'Enter a costume description, or enrich details to generate a costume'
    }"
    :description="gen.settings.description"
    :enriching="gen.enrichState.status === 'running'"
    :readonly="readonly"
    :disabled="disabled"
    @update:description="gen.setSettings({ description: $event })"
    @enrich="handleEnrich"
  >
    <template #extra>
      <ReferenceImageInput
        :key="gen.id"
        :costumes="gen.sprite?.costumes ?? []"
        :selection="gen.referenceImageSelection"
        :fallback-costume-id="gen.sprite?.defaultCostume?.id ?? null"
        @update:selection="gen.setReferenceImageSelection($event)"
      />
      <FacingInput :value="gen.settings.facing" @update:value="gen.setSettings({ facing: $event })" />
      <ArtStyleInput :value="gen.settings.artStyle" @update:value="gen.setSettings({ artStyle: $event })" />
      <PerspectiveInput :value="gen.settings.perspective" @update:value="gen.setSettings({ perspective: $event })" />
    </template>
    <template #submit>
      <UIButton
        v-radar="{
          name: 'submit',
          desc: 'Click to generate a costume'
        }"
        :type="submitType"
        :disabled="buttonDisabled"
        :loading="isGenerating"
        @click="handleGenerate"
      >
        {{ $t(submitText) }}
      </UIButton>
    </template>
  </SettingsInput>
</template>
