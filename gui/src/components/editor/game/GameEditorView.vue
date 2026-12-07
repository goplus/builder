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
      <EditorPreview simple-mode :controls-anchor="simpleControlsAnchor" :ruler-enabled="rulerEnabled" />
    </div>
  </template>
  <div
    v-if="mode !== EditMode.Simple"
    v-show="isPreviewMode"
    ref="previewColumnRef"
    class="order-1 min-w-0 flex flex-none flex-col gap-xl"
    :class="{ 'h-full overflow-y-auto': isPortraitLayout }"
    :style="previewColumnStyle"
  >
    <div v-if="isPortraitLayout" class="min-h-full flex flex-none gap-xl">
      <div class="min-w-0 flex flex-[1_1_0] flex-col gap-xl">
        <EditorPreview class="min-w-0 flex-none" :ruler-enabled="rulerEnabled" />
        <EditorPanels layout="portrait" />
      </div>
      <UICard
        v-radar="{ name: 'sprites-panel', desc: 'Panel containing sprites for the project' }"
        class="min-w-0 flex-none"
        :style="{ width: `${paneLayout?.spriteRailWidth ?? 104}px` }"
      >
        <SpritesPanel layout="vertical" header-height="large" />
      </UICard>
    </div>
    <template v-else>
      <EditorPreview class="min-w-0" :fill-container="isFocusedLayout" :ruler-enabled="rulerEnabled" />
      <EditorPanels v-if="!isFocusedLayout" layout="landscape" />
    </template>
  </div>
  <!-- Using v-show preserves some page states, e.g. code editor scroll pos -->
  <!-- Using overflow-visible class to avoid cutting dropdown menu of CodeTextEditor (monaco) -->
  <UICard
    v-if="mode !== EditMode.Simple"
    v-show="isPreviewMode"
    id="project-code-pane"
    v-radar="{ name: `${selected.type}-editor`, desc: `Main editor panel for editing ${selected.type}` }"
    class="relative order-2 min-h-0 min-w-0 flex flex-[1_1_0] flex-col overflow-visible!"
    :style="editorPaneStyle"
  >
    <div class="min-h-0 flex flex-[1_1_0] flex-col">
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
        :bottom-inset="consoleSafeArea"
      />
      <StageEditor
        v-else-if="selected.type === 'stage'"
        :stage="project.stage"
        :state="editorCtx.state.stageState"
        :bottom-inset="consoleSafeArea"
      />
      <EditorPlaceholder v-else />
    </div>
    <div
      v-show="running.mode === 'debug'"
      class="absolute inset-x-0 bottom-0 z-20 min-h-0 border-t border-t-dividing-line-2 bg-grey-100"
      :style="{ height: `${consoleHeight}px` }"
    >
      <div
        ref="consoleResizeHandleEl"
        v-radar="{
          name: 'console-resize-handle',
          label: $t({ en: 'Resize code and console panels', zh: '调整代码与控制台区域高度' }),
          desc: 'Drag to resize code and console panels'
        }"
        role="separator"
        aria-orientation="horizontal"
        :aria-valuemin="MIN_CONSOLE_HEIGHT"
        :aria-valuemax="maxConsoleHeight"
        :aria-valuenow="Math.round(consoleHeight)"
        :title="$t({ en: 'Drag to resize', zh: '拖动调整高度' })"
        tabindex="0"
        class="absolute inset-x-0 -top-1.75 z-10 h-3.25 cursor-row-resize transition-colors hover:bg-black/5 focus-visible:bg-black/5 focus-visible:outline-none"
        :class="{ 'bg-black/10': isConsoleResizing }"
        @keydown="handleConsoleResizeKey"
      ></div>
      <ConsolePanel
        v-radar="{
          name: 'console-panel',
          desc: 'Console panel showing runtime output and errors',
          visible: running.mode === 'debug'
        }"
        class="h-full"
      />
    </div>
  </UICard>
  <MapEditor
    v-if="mode === EditMode.Map"
    :project="editorCtx.project"
    :selected-sprite-id="editorCtx.state.selectedSprite?.id ?? null"
    @update:selected-sprite-id="handleSpriteSelect"
  />
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useContentSize } from '@/utils/dom'
import { getCleanupSignal } from '@/utils/disposable'
import { UICard, useResponsive } from '@/components/ui'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import SpriteEditor from './sprite/SpriteEditor.vue'
import StageEditor from './stage/StageEditor.vue'
import EditorPreview from './preview/EditorPreview.vue'
import EditorPanels from './panels/EditorPanels.vue'
import SpritesPanel from './panels/sprite/SpritesPanel.vue'
import ConsolePanel from './panels/ConsolePanel.vue'
import EditorPlaceholder from './common/placeholder/EditorPlaceholder.vue'
import { useEditorCtx } from './EditorContextProvider.vue'
import { EditMode } from './editor-state'
import MapEditor from './map-editor/MapEditor.vue'
import { useSpxEditorCopilot } from './copilot'
import { CodeEditorUI } from './spx-code-editor'
import { getPaneLayout, type EditorLayout } from './pane-layout'

const props = withDefaults(
  defineProps<{
    layout?: EditorLayout
    rulerEnabled?: boolean
  }>(),
  { layout: 'landscape', rulerEnabled: false }
)

const editorCtx = useEditorCtx()
const project = computed(() => editorCtx.project)
const selected = computed(() => editorCtx.state.selected)
const mode = computed(() => editorCtx.state.selectedEditMode)
const selectedSprite = computed(() => (selected.value.type === 'sprite' ? selected.value.sprite : null))
const simpleControlsAnchor = ref<HTMLElement | null>(null)
const running = computed(() => editorCtx.state.runtime.running)
const isPreviewMode = computed(() => editorCtx.state.selectedEditMode === EditMode.Default)
const isFocusedLayout = computed(() => props.layout === 'focused')
const isPortraitLayout = computed(() => props.layout === 'portrait')
const isLargeScreen = useResponsive('desktop-large')
const previewColumnRef = ref<HTMLElement | null>(null)
const editorSize = useContentSize(() => previewColumnRef.value?.parentElement ?? null)
const paneLayout = computed(() => {
  const size = editorSize.value
  if (size == null) return null
  return getPaneLayout(size, project.value.viewportSize, props.layout, isLargeScreen.value)
})
const previewColumnStyle = computed(() => ({ width: `${paneLayout.value?.previewWidth ?? 496}px` }))
const CONSOLE_LINE_HEIGHT = 16
const CONSOLE_ITEM_GAP = 4
const CONSOLE_VERTICAL_PADDING = 24
const MIN_CONSOLE_HEIGHT = CONSOLE_LINE_HEIGHT * 3 + CONSOLE_ITEM_GAP * 2 + CONSOLE_VERTICAL_PADDING
const MIN_CODE_HEIGHT = 240
const preferredConsoleHeight = ref(MIN_CONSOLE_HEIGHT)
const maxConsoleHeight = computed(() =>
  Math.max(MIN_CONSOLE_HEIGHT, (editorSize.value?.height ?? 672) - MIN_CODE_HEIGHT)
)
const consoleHeight = computed(() => Math.min(maxConsoleHeight.value, preferredConsoleHeight.value))
const consoleSafeArea = computed(() => (running.value.mode === 'debug' ? consoleHeight.value : 0))
const consoleResizeHandleEl = ref<HTMLDivElement>()
const isConsoleResizing = ref(false)
const editorPaneStyle = computed(() => ({
  userSelect: isConsoleResizing.value ? 'none' : undefined,
  '--editor-console-safe-area': `${consoleSafeArea.value}px`
}))

function setConsoleHeight(height: number) {
  preferredConsoleHeight.value = Math.min(maxConsoleHeight.value, Math.max(MIN_CONSOLE_HEIGHT, height))
}

watchEffect((onCleanup) => {
  if (consoleResizeHandleEl.value == null) return
  const signal = getCleanupSignal(onCleanup)
  let resizing = { initialClientY: 0, initialHeight: 0 }

  function handleMouseMove(event: MouseEvent) {
    setConsoleHeight(resizing.initialHeight - (event.clientY - resizing.initialClientY))
  }

  function endResizing() {
    isConsoleResizing.value = false
    window.removeEventListener('mousemove', handleMouseMove)
    window.removeEventListener('mouseup', endResizing)
  }

  consoleResizeHandleEl.value.addEventListener(
    'mousedown',
    (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      isConsoleResizing.value = true
      resizing = {
        initialClientY: event.clientY,
        initialHeight: consoleHeight.value
      }
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', endResizing)
    },
    { signal }
  )
  signal.addEventListener('abort', endResizing)
})

function handleConsoleResizeKey(event: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  setConsoleHeight(
    event.key === 'Home'
      ? MIN_CONSOLE_HEIGHT
      : event.key === 'End'
        ? maxConsoleHeight.value
        : consoleHeight.value + (event.key === 'ArrowUp' ? 16 : -16)
  )
}

useSpxEditorCopilot()

function handleSpriteSelect(spriteId: string | null) {
  if (spriteId == null) return
  editorCtx.state.selectSprite(spriteId)
}
</script>
