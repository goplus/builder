<script lang="ts" setup>
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useEnsureSignedIn } from '@/utils/user'
import type { SpriteGen } from '@/models/game/gen/sprite-gen'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import ReferenceImageButton from '../common/ReferenceImageButton.vue'
import ArtStyleInput from '../common/ArtStyleInput.vue'
import PerspectiveInput from '../common/PerspectiveInput.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import SpriteCategoryInput from './SpriteCategoryInput.vue'

const props = defineProps<{
  gen: SpriteGen
  disabled?: boolean
  descriptionPlaceholder?: string | null
}>()

const emit = defineEmits<{
  submit: []
}>()

const readonly = computed(() => props.gen.result != null)
const enriching = computed(() => props.gen.enrichState.status === 'running')
const imageGenerating = computed(() => props.gen.imagesGenState.status === 'running')
const contentPreparing = computed(() => props.gen.contentPreparingState.status === 'running')
const disabled = computed(() => props.disabled || imageGenerating.value || contentPreparing.value)
const buttonDisabled = computed(() => disabled.value || enriching.value || props.gen.settings.description === '')

const i18n = useI18n()
const ensureSignedIn = useEnsureSignedIn()

const handleEnrich = useMessageHandle(
  async () => {
    const gen = props.gen
    await ensureSignedIn()
    return gen.enrich(i18n.lang.value)
  },
  {
    en: 'Failed to enrich sprite details',
    zh: '丰富精灵细节失败'
  }
).fn

const handleSubmit = useMessageHandle(
  async () => {
    const gen = props.gen
    await ensureSignedIn()
    emit('submit') // For asset-library-modal, listen to event `submit` and do jump (from asset-library to sprite-gen)
    try {
      await gen.genImages(i18n.lang.value)
    } catch (err) {
      // Inline failure state is already rendered by `imagesGenState`.
      if (err instanceof Cancelled || gen.imagesGenState.status === 'failed') return
      throw err
    }
  },
  {
    en: 'Failed to generate sprite',
    zh: '生成精灵失败'
  }
).fn

const submitText = computed(() => {
  if (props.gen.imagesGenState.status === 'initial') return { en: 'Generate', zh: '生成' }
  return { en: 'Regenerate', zh: '重新生成' }
})
</script>

<template>
  <EnrichableSettingsInput
    v-radar="{
      name: 'sprite-generation-settings',
      desc: 'Enter a sprite description, or enrich details to generate a sprite'
    }"
    :description="gen.settings.description"
    :enriching="enriching"
    :description-placeholder="descriptionPlaceholder"
    :disabled="disabled"
    :readonly="readonly"
    @update:description="gen.setSettings({ description: $event })"
    @enrich="handleEnrich"
  >
    <template #extra>
      <ReferenceImageButton :file="gen.referenceImage" @update:file="gen.setReferenceImage($event)" />
      <SpriteCategoryInput :value="gen.settings.category" @update:value="gen.setSettings({ category: $event })" />
      <ArtStyleInput :value="gen.settings.artStyle" @update:value="gen.setSettings({ artStyle: $event })" />
      <PerspectiveInput :value="gen.settings.perspective" @update:value="gen.setSettings({ perspective: $event })" />
    </template>
    <template #submit>
      <EnrichableSubmitButton
        :radar="{ name: 'submit', desc: 'Click to generate sprite images' }"
        :enriched="gen.enrichState.status === 'finished'"
        :enriching="enriching"
        :disabled="buttonDisabled"
        :loading="imageGenerating"
        @enrich="handleEnrich"
        @submit="handleSubmit"
      >
        {{ $t(submitText) }}
      </EnrichableSubmitButton>
    </template>
  </EnrichableSettingsInput>
</template>
