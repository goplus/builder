<script lang="ts" setup>
import { useI18n } from '@/utils/i18n'
import { ArtStyle, Perspective } from '@/apis/common'
import { enrichCostumeSettings, Facing } from '@/apis/aigc'
import type { GameProject } from '@/models/game/project'
import { getProjectSettings, getSpriteSettings } from '@/models/game/gen/common'
import type { CostumeGen, CostumeGenSubmitInput } from '@/models/game/gen/costume-gen'
import { UIButton } from '@/components/ui'
import { useGameEditorContext } from '@/components/editor/game/EditorContextProvider.vue'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import ReferenceImageInput from '../common/ReferenceImageInput.vue'
import ArtStyleInput from '../common/ArtStyleInput.vue'
import PerspectiveInput from '../common/PerspectiveInput.vue'
import { useGenSettingsDraft } from '../common/use-gen-settings-draft'
import FacingInput from './FacingInput.vue'

const props = withDefaults(
  defineProps<{
    gen: CostumeGen
    project: GameProject
    submitType?: 'primary' | 'secondary'
    generate?: ((input: CostumeGenSubmitInput) => Promise<void>) | null
  }>(),
  {
    submitType: 'primary',
    generate: null
  }
)

const i18n = useI18n()
const editorCtx = useGameEditorContext()

const {
  draft,
  referenceSelection,
  readonly,
  isGenerating,
  isEnriching,
  disabled,
  submitDisabled,
  submitText,
  handleEnrich,
  handleGenerate
} = useGenSettingsDraft({
  gen: () => props.gen,
  generateState: (gen) => editorCtx.state.genState.getGenerateState(gen),
  finishState: (gen) => editorCtx.state.genState.getFinishState(gen),
  initialDraft: () => ({
    description: '',
    facing: Facing.Unspecified,
    artStyle: ArtStyle.Unspecified,
    perspective: Perspective.Unspecified
  }),
  syncDraft: (gen, d) => {
    const settings = gen.currentVersion?.settings ?? gen.settings
    d.description = settings.description
    d.facing = settings.facing
    d.artStyle = settings.artStyle
    d.perspective = settings.perspective
  },
  enrich: async (gen, sprite, d, signal) => {
    const enriched = await enrichCostumeSettings(
      d.description,
      { ...gen.settings, ...d },
      getSpriteSettings(sprite),
      getProjectSettings(props.project),
      i18n.lang.value,
      signal
    )
    if (signal.aborted) return
    d.description = enriched.description
    d.facing = enriched.facing
    d.artStyle = enriched.artStyle
    d.perspective = enriched.perspective
  },
  enrichErrorMessage: {
    en: 'Failed to enrich costume details',
    zh: '丰富造型细节失败'
  },
  generate: (gen, input) =>
    props.generate != null ? props.generate(input) : editorCtx.state.genState.startGenerate(gen, input),
  generateErrorMessage: {
    en: 'Failed to generate costume',
    zh: '生成造型失败'
  }
})
</script>

<template>
  <EnrichableSettingsInput
    v-radar="{
      name: 'costume-generation-settings',
      desc: 'Enter a costume description, or enrich details to generate a costume'
    }"
    :description="draft.description"
    :enriching="isEnriching"
    :readonly="readonly"
    :disabled="disabled"
    @update:description="draft.description = $event"
    @enrich="handleEnrich"
  >
    <template #extra>
      <ReferenceImageInput
        :key="gen.id"
        :costumes="gen.sprite?.costumes ?? []"
        :selection="referenceSelection"
        :fallback-costume-id="gen.sprite?.defaultCostume?.id ?? null"
        @update:selection="referenceSelection = $event"
      />
      <FacingInput :value="draft.facing" @update:value="draft.facing = $event" />
      <ArtStyleInput :value="draft.artStyle" @update:value="draft.artStyle = $event" />
      <PerspectiveInput :value="draft.perspective" @update:value="draft.perspective = $event" />
    </template>
    <template #submit>
      <UIButton
        v-radar="{
          name: 'submit',
          desc: 'Click to generate a costume'
        }"
        :type="submitType"
        :disabled="submitDisabled"
        :loading="isGenerating"
        @click="handleGenerate"
      >
        {{ $t(submitText) }}
      </UIButton>
    </template>
  </EnrichableSettingsInput>
</template>
