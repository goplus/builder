<script lang="ts" setup>
import { useI18n } from '@/utils/i18n'
import { AnimationLoopMode, ArtStyle, Perspective } from '@/apis/common'
import { enrichAnimationSettings } from '@/apis/aigc'
import type { GameProject } from '@/models/game/project'
import { getProjectSettings, getSpriteSettings } from '@/models/game/gen/common'
import type { AnimationGen, AnimationGenSubmitInput } from '@/models/game/gen/animation-gen'
import { validateAnimationReferenceImage } from '@/models/game/gen/reference-image'
import { UIButton } from '@/components/ui'
import { useGameEditorContext } from '@/components/editor/game/EditorContextProvider.vue'
import EnrichableSettingsInput from '../common/EnrichableSettingsInput.vue'
import ReferenceImageInput from '../common/ReferenceImageInput.vue'
import ArtStyleInput from '../common/ArtStyleInput.vue'
import PerspectiveInput from '../common/PerspectiveInput.vue'
import { useGenSettingsDraft } from '../common/use-gen-settings-draft'
import AnimationLoopModeInput from './AnimationLoopModeInput.vue'

const props = withDefaults(
  defineProps<{
    gen: AnimationGen
    project: GameProject
    submitType?: 'primary' | 'secondary'
    generate?: ((input: AnimationGenSubmitInput) => Promise<void>) | null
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
    artStyle: ArtStyle.Unspecified,
    perspective: Perspective.Unspecified,
    loopMode: AnimationLoopMode.NonLoopable
  }),
  syncDraft: (gen, d) => {
    const settings = gen.currentVersion?.settings ?? gen.settings
    d.description = settings.description
    d.artStyle = settings.artStyle
    d.perspective = settings.perspective
    d.loopMode = settings.loopMode
  },
  enrich: async (gen, sprite, d, signal) => {
    const enriched = await enrichAnimationSettings(
      d.description,
      { ...gen.settings, ...d },
      getSpriteSettings(sprite),
      getProjectSettings(props.project),
      i18n.lang.value,
      signal
    )
    if (signal.aborted) return
    d.description = enriched.description
    d.artStyle = enriched.artStyle
    d.perspective = enriched.perspective
    d.loopMode = enriched.loopMode
  },
  enrichErrorMessage: {
    en: 'Failed to enrich animation details',
    zh: '丰富动画细节失败'
  },
  generate: (gen, input) =>
    props.generate != null ? props.generate(input) : editorCtx.state.genState.startGenerate(gen, input),
  generateErrorMessage: {
    en: 'Failed to generate animation',
    zh: '生成动画失败'
  }
})
</script>

<template>
  <EnrichableSettingsInput
    v-radar="{
      name: 'animation-generation-settings',
      desc: 'Enter an animation description, or enrich details to generate an animation'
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
        :clearable="false"
        :validate="validateAnimationReferenceImage"
        @update:selection="referenceSelection = $event"
      />
      <ArtStyleInput :value="draft.artStyle" @update:value="draft.artStyle = $event" />
      <PerspectiveInput :value="draft.perspective" @update:value="draft.perspective = $event" />
      <AnimationLoopModeInput :value="draft.loopMode" @update:value="draft.loopMode = $event" />
    </template>
    <template #submit>
      <UIButton
        v-radar="{ name: 'submit', desc: 'Click to generate an animation' }"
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
