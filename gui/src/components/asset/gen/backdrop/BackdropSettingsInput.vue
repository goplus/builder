<script lang="ts" setup>
import { computed, onScopeDispose, watch } from 'vue'
import { useI18n } from '@/utils/i18n'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useEnsureSignedIn } from '@/utils/user'
import { enrichBackdropSettings } from '@/apis/aigc'
import type { File } from '@/models/common/file'
import { getProjectSettings } from '@/models/game/gen/common'
import type { BackdropGen, BackdropGenSettings } from '@/models/game/gen/backdrop-gen'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import PerspectiveInput from '../common/PerspectiveInput.vue'
import ArtStyleInput from '../common/ArtStyleInput.vue'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import ReferenceImageButton from '../common/ReferenceImageButton.vue'
import BackdropCategoryInput from './BackdropCategoryInput.vue'
import type { BackdropGenDraft } from './draft'

const props = withDefaults(
  defineProps<{
    gen: BackdropGen
    draft: BackdropGenDraft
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

const { project, genState, history } = useGameEditorState()

function updateSettings(updates: Partial<BackdropGenSettings>) {
  Object.assign(props.draft.settings, updates)
}

function updateReferenceImage(referenceImage: File | null) {
  Object.assign(props.draft, { referenceImage })
}

const i18n = useI18n()

const ensureSignedIn = useEnsureSignedIn()

let enrichController: AbortController | null = null
function abortEnrich() {
  enrichController?.abort(new Cancelled('enrich cancelled'))
  enrichController = null
}
onScopeDispose(abortEnrich)
watch(() => props.gen.currentTaskId, abortEnrich)

const { fn: handleEnrich, isLoading: enriching } = useMessageHandle(
  async () => {
    const draft = props.draft
    await ensureSignedIn()
    if (props.draft !== draft) return
    abortEnrich()
    const controller = new AbortController()
    enrichController = controller
    try {
      const {
        name,
        referenceImageUrl: _,
        ...settings
      } = await enrichBackdropSettings(
        draft.settings.description,
        { ...draft.settings, name: draft.name, referenceImageUrl: null },
        getProjectSettings(project),
        i18n.lang.value,
        controller.signal
      )
      if (controller.signal.aborted) return
      Object.assign(draft, { name, settings, enriched: true })
    } catch (err) {
      if (controller.signal.aborted || err instanceof Cancelled) return
      throw err
    } finally {
      if (enrichController === controller) enrichController = null
    }
  },
  {
    en: 'Failed to enrich backdrop details',
    zh: '丰富背景细节失败'
  }
)

const generateState = computed(() => genState.getGenerateState(props.gen))
const submitting = computed(() => generateState.value.status === 'running')
const submitDisabled = computed(() => props.disabled || enriching.value || props.draft.settings.description === '')

const handleSubmit = useMessageHandle(
  async () => {
    const { gen, draft } = props
    await ensureSignedIn()
    emit('submit') // For asset-library-modal, listen to event `submit` and do jump (from asset-library to backdrop-gen)
    const input = { name: draft.name, settings: { ...draft.settings }, referenceImage: draft.referenceImage }
    try {
      await genState.startGenerate(gen, input, (commit) =>
        history.doAction({ name: { en: 'Generate backdrop', zh: '生成背景' } }, () => {
          commit()
          if (gen.parent == null) project.stage.addBackdropGen(gen)
        })
      )
    } catch (err) {
      // Inline failure state is already rendered by `generateState`.
      if (err instanceof Cancelled || genState.getGenerateState(gen).status === 'failed') return
      throw err
    }
  },
  { en: 'Failed to generate backdrop', zh: '生成背景失败' }
).fn

const submitText = computed(() => {
  if (generateState.value.status === 'initial') return { en: 'Generate', zh: '生成' }
  return { en: 'Regenerate', zh: '重新生成' }
})
</script>

<template>
  <EnrichableSettingsInput
    v-radar="{
      name: 'backdrop-generation-settings',
      desc: 'Enter a backdrop description, or enrich details to generate a backdrop'
    }"
    :description="draft.settings.description"
    :enriching="enriching"
    :description-placeholder="descriptionPlaceholder"
    :disabled="disabled || submitting"
    @update:description="updateSettings({ description: $event })"
    @enrich="handleEnrich"
  >
    <template #extra>
      <ReferenceImageButton :file="draft.referenceImage" @update:file="updateReferenceImage($event)" />
      <BackdropCategoryInput :value="draft.settings.category" @update:value="updateSettings({ category: $event })" />
      <ArtStyleInput :value="draft.settings.artStyle" @update:value="updateSettings({ artStyle: $event })" />
      <PerspectiveInput :value="draft.settings.perspective" @update:value="updateSettings({ perspective: $event })" />
    </template>
    <template #submit>
      <EnrichableSubmitButton
        :radar="{ name: 'submit', desc: 'Click to generate backdrop images' }"
        :enriched="draft.enriched"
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
