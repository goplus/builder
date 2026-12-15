<template>
  <template v-if="mode === EditMode.Simple">
    <UICard
      v-if="selectedSprite != null"
      v-radar="{ name: 'simple-code-editor', desc: 'Focused code editor for the selected course sprite' }"
      class="relative min-w-0 flex-[3.5_1_0] flex flex-col overflow-visible!"
    >
      <CodeEditorUI
        :code-file-path="selectedSprite.codeFilePath"
        :read-only="editorCtx.state.codeReadOnly"
        :read-only-message="editorCtx.state.codeReadOnlyReason"
        simple-mode
      />
      <div class="absolute right-3 bottom-4 z-10 flex items-center gap-4">
        <div ref="simpleControlsAnchor"></div>
        <DockedCopilotUI />
      </div>
    </UICard>
    <EditorPlaceholder v-else />
    <div class="min-w-[660px] flex-[3_1_0] flex flex-col">
      <EditorPreview simple-mode :controls-anchor="simpleControlsAnchor" />
    </div>
  </template>
  <!-- Using v-show preserves some page states, e.g. code editor scroll pos -->
  <!-- Using overflow-visible class to avoid cutting dropdown menu of CodeTextEditor (monaco) -->
  <UICard
    v-if="mode !== EditMode.Simple"
    v-show="mode === EditMode.Default"
    :id="standalone ? 'project-code-pane' : null"
    v-radar="{
      name: `${selected.type}-editor`,
      desc: `Main editor panel for editing ${selected.type}`
    }"
    class="relative flex-[1_1_0] min-w-0 flex flex-col overflow-visible!"
    :class="{ 'min-h-[max(20rem,45vh)] [contain:size]': paneLayout?.stacked === true }"
  >
    <!--
      TODO: optimize performance for switching between editors, which corresponds to selection change.
      There's known issue with Vue `KeepAlive`:
      * It increases difficulty of implementing the inner components.
        For example: we need to listen to extra events (activated/deactivated) to do initialization and cleanup.
      * We use custom directive to capture UI information, which does not work well with KeepAlive.
        For details, see: https://github.com/vuejs/core/issues/2349
    -->
    <SpriteEditor
      v-if="selected.type === 'sprite' && selected.sprite != null"
      :sprite="selected.sprite"
      :state="editorCtx.state.spriteState!"
      :pane-width="paneLayout?.codeWidth"
    />
    <StageEditor
      v-else-if="selected.type === 'stage'"
      :stage="project.stage"
      :state="editorCtx.state.stageState"
      :pane-width="paneLayout?.codeWidth"
    />
    <EditorPlaceholder v-else />
  </UICard>
  <div
    v-if="mode !== EditMode.Simple"
    v-show="mode === EditMode.Default"
    ref="previewPane"
    class="min-w-0 flex flex-none flex-col gap-xl"
    :class="{
      'classic-preview': paneLayout != null,
      'order-first': paneLayout != null,
      '[contain:size]': paneLayout != null && !paneLayout.stacked,
      'stacked-preview': paneLayout?.stacked
    }"
    :style="{
      width: `${paneLayout?.previewWidth ?? defaultPreviewWidth}px`,
      '--asset-panels-width': paneLayout?.stacked ? `${defaultPreviewWidth}px` : undefined
    }"
  >
    <EditorPreview :standalone="standalone" :classic-layout="paneLayout != null" />
    <EditorPanels :stage-first="paneLayout != null" />
  </div>
  <MapEditor
    v-if="mode === EditMode.Map"
    :project="editorCtx.project"
    :selected-sprite-id="editorCtx.state.selectedSprite?.id ?? null"
    @update:selected-sprite-id="handleSpriteSelect"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useContentSize } from '@/utils/dom'
import { UICard } from '@/components/ui'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import SpriteEditor from './sprite/SpriteEditor.vue'
import StageEditor from './stage/StageEditor.vue'
import EditorPreview from './preview/EditorPreview.vue'
import EditorPanels from './panels/EditorPanels.vue'
import EditorPlaceholder from './common/placeholder/EditorPlaceholder.vue'
import { useEditorCtx } from './EditorContextProvider.vue'
import { EditMode } from './editor-state'
import MapEditor from './map-editor/MapEditor.vue'
import { useSpxEditorCopilot } from './copilot'
import { CodeEditorUI } from './spx-code-editor'
import { defaultPreviewWidth, getClassicPaneLayout } from './pane-layout'

const props = defineProps<{ standalone?: boolean }>()
const editorCtx = useEditorCtx()
const project = computed(() => editorCtx.project)
const selected = computed(() => editorCtx.state.selected)
const mode = computed(() => editorCtx.state.selectedEditMode)
const selectedSprite = computed(() => (selected.value.type === 'sprite' ? selected.value.sprite : null))
const simpleControlsAnchor = ref<HTMLElement | null>(null)

const previewPane = ref<HTMLElement | null>(null)
const editorSize = useContentSize(() => (props.standalone ? previewPane.value?.parentElement ?? null : null))
const paneLayout = computed(() => {
  if (!props.standalone || mode.value !== EditMode.Default || editorSize.value == null) return null
  return getClassicPaneLayout(editorSize.value.width, project.value.viewportSize)
})

useSpxEditorCopilot()

function handleSpriteSelect(spriteId: string | null) {
  if (spriteId == null) return
  editorCtx.state.selectSprite(spriteId)
}
</script>

<style scoped>
.stacked-preview {
  flex-flow: row wrap;
  align-items: stretch;
}

.stacked-preview > :deep(.editor-preview) {
  flex: 1 1 15rem;
  min-width: 0;
  max-height: none;
}

.stacked-preview > :deep(:not(.editor-preview)) {
  flex: 0 1 var(--asset-panels-width);
  min-width: 0;
}

.stacked-preview > :deep(*) {
  height: clamp(14rem, 35vh, 21rem);
}
</style>
