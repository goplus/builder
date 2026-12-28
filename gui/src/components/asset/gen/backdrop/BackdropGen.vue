<script setup lang="ts">
import { computed, ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { AssetType } from '@/apis/asset'
import type { Backdrop } from '@/models/game/backdrop'
import { asset2Backdrop } from '@/models/game/common/asset'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { UIButton } from '@/components/ui'
import BackdropItem from '@/components/asset/library/BackdropItem.vue'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import ImagePreview from '../common/ImagePreview.vue'
import GenResultSelector from '../common/GenResultSelector.vue'
import GenMinimizeButton from '../common/GenMinimizeButton.vue'
import AssetSuggestions from '../common/AssetSuggestions.vue'
import { useAssetSuggestions } from '../common/use-asset-suggestions'
import BackdropSettingInput from './BackdropSettingsInput.vue'
import BackdropImageItem from './BackdropImageItem.vue'
import { useBackdropGenDraft, type BackdropGenDraft } from './draft'

const props = withDefaults(
  defineProps<{
    gen: BackdropGen
    draft?: BackdropGenDraft | null
    descriptionPlaceholder?: string | null
    librarySearchEnabled?: boolean
    /** Whether the generation goes on in the project after its modal is closed. */
    collapsible?: boolean
  }>(),
  {
    draft: null,
    descriptionPlaceholder: null,
    librarySearchEnabled: false,
    collapsible: false
  }
)

const emit = defineEmits<{
  resolved: [Backdrop]
  collapse: []
}>()

const { genState } = useGameEditorState()
const localDraft = useBackdropGenDraft(() => (props.draft == null ? props.gen : null))
const activeDraft = computed(() => props.draft ?? localDraft.value!)
const generateState = computed(() => genState.getGenerateState(props.gen))
const imageIndex = computed(() => props.gen.versions.current?.imageIndex ?? null)
const image = computed(() => (imageIndex.value == null ? null : generateState.value.result?.[imageIndex.value] ?? null))

const handleSubmit = useMessageHandle(
  async () => {
    if (image.value == null) throw new Error('image expected')
    const backdrop = await props.gen.finish(image.value)
    emit('resolved', backdrop)
  },
  {
    en: 'Failed to create backdrop',
    zh: '创建背景失败'
  }
)

// The preview area remains visible once the user has selected any generated image.
// Example: if a user selects an image and then triggers regeneration,
// the preview area stays visible even when no image is selected during or after generation.
const hasPreview = ref(imageIndex.value != null)
function handleImageSelect(index: number) {
  props.gen.setImageIndex(index)
  hasPreview.value = true
}

const isLibrarySearchEnabled = computed(
  () => props.librarySearchEnabled && props.gen.versions.current == null && generateState.value.status === 'initial'
)

const {
  keyword,
  suggestions,
  isLoading: isSuggestionsLoading,
  selected: selectedAsset,
  toggle: toggleSelectedAsset
} = useAssetSuggestions(AssetType.Backdrop, () => activeDraft.value.settings.description, isLibrarySearchEnabled)

const handleUseAsset = useMessageHandle(
  async () => {
    if (selectedAsset.value == null) throw new Error('no asset selected')
    const backdrop = await asset2Backdrop(selectedAsset.value)
    emit('resolved', backdrop)
  },
  {
    en: 'Failed to use asset',
    zh: '使用素材失败'
  }
)
</script>

<template>
  <main
    v-radar="{ name: 'backdrop-generation', desc: 'Interface for generating and selecting backdrops' }"
    class="backdrop-gen h-full flex flex-col items-stretch"
  >
    <LayoutWithPreview :has-preview="hasPreview">
      <BackdropSettingInput
        :class="{ 'h-75': hasPreview }"
        :gen="gen"
        :draft="activeDraft"
        :disabled="handleSubmit.isLoading.value"
        :description-placeholder="descriptionPlaceholder"
      />
      <!-- Fixed height to prevent layout shift when suggestions appear/disappear -->
      <div class="h-42.5">
        <AssetSuggestions
          v-if="isLibrarySearchEnabled"
          :type="AssetType.Backdrop"
          :loading="isSuggestionsLoading"
          :keyword="keyword"
          :suggestions="suggestions"
          :selected="selectedAsset"
          @toggle="toggleSelectedAsset"
        >
          <template #item="{ asset, selected, onClick }">
            <BackdropItem :asset="asset" :selected="selected" @click="onClick" />
          </template>
        </AssetSuggestions>
        <GenResultSelector
          :state="generateState"
          :selected="imageIndex"
          :disabled="handleSubmit.isLoading.value"
          :back="genState.canGoPreviousVersion(gen) ? () => genState.previousVersion(gen) : null"
          @select="handleImageSelect"
        >
          <template #loading-item>
            <BackdropImageItem loading />
          </template>
          <template #item="{ file, active, onClick }">
            <BackdropImageItem :file="file" :active="active" @click="onClick" />
          </template>
          <template #tip>
            <template v-if="generateState.status === 'running'">
              {{ $t({ en: 'Generating a backdrop...', zh: '正在生成背景...' }) }}
            </template>
            <template v-else-if="generateState.status === 'finished'">
              {{
                $t({
                  en: 'Select the backdrop you like the most, or generate new ones.',
                  zh: '选择你最喜欢的一个背景，或者重新生成。'
                })
              }}
            </template>
          </template>
        </GenResultSelector>
      </div>

      <template #preview>
        <ImagePreview :file="image" />
      </template>
    </LayoutWithPreview>
    <footer class="w-full flex-none flex justify-end gap-4 px-6 py-5">
      <GenMinimizeButton v-if="collapsible" @click="emit('collapse')" />
      <UIButton
        v-if="selectedAsset != null"
        v-radar="{
          name: 'use',
          desc: 'Click to use the selected library asset'
        }"
        type="primary"
        size="large"
        @click="handleUseAsset.fn"
      >
        {{ $t({ en: 'Use', zh: '采用' }) }}
      </UIButton>
      <UIButton
        v-else
        v-radar="{
          name: 'use',
          desc: 'Finish and use the generated backdrop in the project'
        }"
        type="primary"
        size="large"
        :disabled="image == null"
        :loading="handleSubmit.isLoading.value"
        @click="handleSubmit.fn"
      >
        {{ $t({ en: 'Use', zh: '采用' }) }}
      </UIButton>
    </footer>
  </main>
</template>

<style scoped>
.backdrop-gen {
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
