<script lang="ts" setup>
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useEnsureSignedIn } from '@/utils/user'
import type { GameProject } from '@/models/game/project'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import PerspectiveInput from '../common/PerspectiveInput.vue'
import ArtStyleInput from '../common/ArtStyleInput.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import ReferenceImageButton from '../common/ReferenceImageButton.vue'
import BackdropCategoryInput from './BackdropCategoryInput.vue'

const props = withDefaults(
  defineProps<{
    gen: BackdropGen
    project: GameProject
    descriptionPlaceholder?: string | null
    // TODO: Clarify if disabled logic should live in this component or be delegated to parent
    disabled?: boolean
  }>(),
  {
    descriptionPlaceholder: null,
    disabled: false
  }
)

const emit = defineEmits<{
  submit: []
}>()

const submitDisabled = computed(
  () => props.disabled || props.gen.enrichState.status === 'running' || props.gen.settings.description === ''
)

const submitting = computed(() => props.gen.imagesGenState.status === 'running')
const enriching = computed(() => props.gen.enrichState.status === 'running')

const i18n = useI18n()

const ensureSignedIn = useEnsureSignedIn()

const handleEnrich = useMessageHandle(
  async () => {
    const gen = props.gen
    await ensureSignedIn()
    return gen.enrich(props.project, i18n.lang.value)
  },
  {
    en: 'Failed to enrich backdrop details',
    zh: '丰富背景细节失败'
  }
).fn

const handleSubmit = useMessageHandle(
  async () => {
    await ensureSignedIn()
    emit('submit') // For asset-library-modal, listen to event `submit` and do jump (from asset-library to backdrop-gen)
    try {
      await props.gen.genImages()
    } catch (err) {
      // Inline failure state is already rendered by `imagesGenState`.
      if (err instanceof Cancelled || props.gen.imagesGenState.status === 'failed') return
      throw err
    }
  },
  { en: 'Failed to generate backdrop', zh: '生成背景失败' }
).fn

const submitText = computed(() => {
  if (props.gen.imagesGenState.status === 'initial') return { en: 'Generate', zh: '生成' }
  return { en: 'Regenerate', zh: '重新生成' }
})
</script>

<template>
  <EnrichableSettingsInput
    v-radar="{
      name: 'backdrop-generation-settings',
      desc: 'Enter a backdrop description, or enrich details to generate a backdrop'
    }"
    :description="gen.settings.description"
    :enriching="enriching"
    :description-placeholder="descriptionPlaceholder"
    :disabled="disabled || submitting"
    @update:description="gen.setSettings({ description: $event })"
    @enrich="handleEnrich"
  >
    <template #extra>
      <ReferenceImageButton :file="gen.referenceImage" @update:file="gen.setReferenceImage($event)" />
      <BackdropCategoryInput :value="gen.settings.category" @update:value="gen.setSettings({ category: $event })" />
      <ArtStyleInput :value="gen.settings.artStyle" @update:value="gen.setSettings({ artStyle: $event })" />
      <PerspectiveInput :value="gen.settings.perspective" @update:value="gen.setSettings({ perspective: $event })" />
    </template>
    <template #submit>
      <EnrichableSubmitButton
        :radar="{ name: 'submit', desc: 'Click to generate backdrop images' }"
        :enriched="gen.enrichState.status === 'finished'"
        :enriching="enriching"
        :disabled="submitDisabled"
        :loading="submitting"
        @enrich="handleEnrich"
        @submit="handleSubmit"
        >{{ $t(submitText) }}</EnrichableSubmitButton
      >
    </template>
  </EnrichableSettingsInput>
</template>
