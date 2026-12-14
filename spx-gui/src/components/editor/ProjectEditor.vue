<template>
  <div
    v-show="isPreviewMode"
    ref="previewPane"
    class="min-w-0 flex flex-none flex-col gap-xl"
    :class="{
      'order-last': paneLayout == null,
      '[contain:size]': paneLayout != null,
      'pointer-events-none': drag != null
    }"
    :style="{ width: `${paneLayout?.previewWidth ?? defaultPreviewWidth}px` }"
  >
    <!-- Reserve the 1rem gap and at least 8rem for the console when the preview grows. -->
    <EditorPreview :class="{ 'max-h-[calc(100%_-_9rem)]': paneLayout != null }" />
    <EditorPanels />
  </div>
  <!-- Using v-show preserves some page states, e.g. code editor scroll pos -->
  <!-- Using overflow-visible class to avoid cutting dropdown menu of CodeTextEditor (monaco) -->
  <UICard
    v-show="isPreviewMode"
    id="project-code-pane"
    v-radar="{ name: `Editor for ${selected.type}`, desc: `Main editor panel for editing ${selected.type}` }"
    class="relative flex-[1_1_0] min-w-0 flex flex-col overflow-visible!"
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
    />
    <StageEditor v-else-if="selected.type === 'stage'" :stage="project.stage" :state="editorCtx.state.stageState" />
    <EditorPlaceholder v-else />
    <div
      v-if="paneLayout != null"
      v-radar="{
        name: $t({ en: 'Resize code and preview panels', zh: '调整代码与预览区域宽度' }),
        desc: 'Drag to resize code and preview panels'
      }"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      aria-controls="project-code-pane"
      :aria-valuemin="paneLayout.minCodeWidth"
      :aria-valuemax="paneLayout.maxCodeWidth"
      :aria-valuenow="paneLayout.codeWidth"
      :title="$t({ en: 'Drag to resize or double-click to reset', zh: '拖动调整宽度，双击恢复默认宽度' })"
      class="group absolute inset-y-0 -left-4 z-10 w-4 touch-none cursor-col-resize select-none flex items-center justify-center focus-visible:outline-none"
      @pointerdown="startResize"
      @pointermove="resize"
      @lostpointercapture="drag = null"
      @keydown="handleResizeKey"
      @dblclick="preferredCodeWidth = null"
    >
      <div
        class="h-12 w-0.5 rounded-full bg-grey-500 group-hover:bg-primary-main group-focus-visible:bg-primary-main"
        :class="{ 'bg-primary-main!': drag != null }"
      ></div>
    </div>
  </UICard>
  <MapEditor
    v-if="!isPreviewMode"
    :project="editorCtx.project"
    :selected-sprite-id="editorCtx.state.selectedSprite?.id ?? null"
    @update:selected-sprite-id="handleSpriteSelect"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { clamp } from 'lodash'
import { useContentSize } from '@/utils/dom'
import { UICard } from '@/components/ui'
import SpriteEditor from './sprite/SpriteEditor.vue'
import StageEditor from './stage/StageEditor.vue'
import EditorPreview from './preview/EditorPreview.vue'
import EditorPanels from './panels/EditorPanels.vue'
import EditorPlaceholder from './common/placeholder/EditorPlaceholder.vue'
import { useEditorCtx } from './EditorContextProvider.vue'
import { EditMode } from './editor-state'
import MapEditor from './map-editor/MapEditor.vue'
import { useSpxEditorCopilot } from './copilot'
import { defaultPreviewWidth, getClassicPaneLayout } from './pane-layout'

const editorCtx = useEditorCtx()
const project = computed(() => editorCtx.project)
const selected = computed(() => editorCtx.state.selected)
const isPreviewMode = computed(() => editorCtx.state.selectedEditMode === EditMode.Default)
const previewPane = ref<HTMLElement | null>(null)
const editorSize = useContentSize(() => previewPane.value?.parentElement ?? null)
const preferredCodeWidth = ref<number | null>(null)
const paneLayout = computed(() => {
  if (editorSize.value == null) return null
  return getClassicPaneLayout(editorSize.value.width, project.value.viewportSize, preferredCodeWidth.value)
})
const drag = ref<{ pointerId: number; x: number; codeWidth: number } | null>(null)

function setCodeWidth(width: number) {
  if (paneLayout.value == null) return
  preferredCodeWidth.value = clamp(width, paneLayout.value.minCodeWidth, paneLayout.value.maxCodeWidth)
}

function startResize(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || paneLayout.value == null) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  drag.value = { pointerId: event.pointerId, x: event.clientX, codeWidth: paneLayout.value.codeWidth }
}

function resize(event: PointerEvent) {
  if (drag.value == null || event.pointerId !== drag.value.pointerId) return
  setCodeWidth(drag.value.codeWidth + drag.value.x - event.clientX)
}

function handleResizeKey(event: KeyboardEvent) {
  const layout = paneLayout.value
  if (layout == null) return
  switch (event.key) {
    case 'ArrowLeft':
      setCodeWidth(layout.codeWidth + 16)
      break
    case 'ArrowRight':
      setCodeWidth(layout.codeWidth - 16)
      break
    case 'Home':
      setCodeWidth(layout.minCodeWidth)
      break
    case 'End':
      setCodeWidth(layout.maxCodeWidth)
      break
    default:
      return
  }
  event.preventDefault()
}

useSpxEditorCopilot()

function handleSpriteSelect(spriteId: string | null) {
  if (spriteId == null) return
  editorCtx.state.selectSprite(spriteId)
}
</script>
