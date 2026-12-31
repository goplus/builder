<template>
  <template v-if="mode === EditMode.Simple">
    <div class="min-w-[660px] flex-[3_1_0] flex flex-col">
      <EditorPreview simple-mode :controls-anchor="simpleControlsAnchor" />
    </div>
    <UICard
      v-if="selectedSprite != null"
      v-radar="{ name: 'simple-code-editor', desc: 'Focused code editor for the selected course sprite' }"
      class="relative min-w-0 flex-[3.5_1_0] flex flex-col overflow-visible!"
    >
      <CodeEditorUI
        :code-file-path="selectedSprite.codeFilePath"
        :read-only="editorState.codeReadOnly"
        :read-only-message="editorState.codeReadOnlyReason"
        simple-mode
      >
        <template #footer>
          <div class="z-10 flex flex-none items-center justify-end gap-4 pr-3 pb-4">
            <div ref="simpleControlsAnchor"></div>
            <DockedCopilotUI />
          </div>
        </template>
      </CodeEditorUI>
    </UICard>
    <EditorPlaceholder v-else />
  </template>
  <div
    v-if="mode !== EditMode.Simple"
    v-show="mode === EditMode.Default"
    class="min-w-0 flex-[0_0_496px] flex flex-col gap-xl"
  >
    <EditorPreview />
    <EditorPanels />
  </div>
  <!-- Using v-show preserves some page states, e.g. code editor scroll pos -->
  <!-- Using overflow-visible class to avoid cutting dropdown menu of CodeTextEditor (monaco) -->
  <UICard
    v-if="mode !== EditMode.Simple"
    v-show="mode === EditMode.Default"
    v-radar="{
      name: `${selected.type}-editor`,
      desc: `Main editor panel for editing ${selected.type}`
    }"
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
      :state="editorState.spriteState!"
    />
    <StageEditor v-else-if="selected.type === 'stage'" :stage="project.stage" :state="editorState.stageState" />
    <EditorPlaceholder v-else />
  </UICard>
  <MapEditor
    v-if="mode === EditMode.Map"
    :project="editorState.project"
    :selected-sprite-id="editorState.selectedSprite?.id ?? null"
    @update:selected-sprite-id="handleSpriteSelect"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { provideSvgFontContext } from '@/utils/img-rendering'
import { createFileWithWebUrl } from '@/models/common/cloud'
import defaultFontUrl from '@/assets/fonts/default/default.ttf?url'
import { UICard } from '@/components/ui'
import DockedCopilotUI from '@/components/copilot/DockedCopilotUI.vue'
import SpriteEditor from './sprite/SpriteEditor.vue'
import StageEditor from './stage/StageEditor.vue'
import EditorPreview from './preview/EditorPreview.vue'
import EditorPanels from './panels/EditorPanels.vue'
import EditorPlaceholder from './common/placeholder/EditorPlaceholder.vue'
import { useGameEditorState } from './GameEditorStateProvider.vue'
import { EditMode } from './editor-state'
import MapEditor from './map-editor/MapEditor.vue'
import { useSpxEditorCopilot } from './copilot'
import { CodeEditorUI } from './spx-code-editor'

const editorState = useGameEditorState()
const project = computed(() => editorState.project)
const selected = computed(() => editorState.selected)
const mode = computed(() => editorState.selectedEditMode)
const selectedSprite = computed(() => (selected.value.type === 'sprite' ? selected.value.sprite : null))
const simpleControlsAnchor = ref<HTMLElement | null>(null)

const defaultFont = createFileWithWebUrl(defaultFontUrl, 'default.ttf')
provideSvgFontContext(() => {
  const fonts = new Map(project.value.fonts.map((font) => [font.name, font.file]))
  fonts.set('default', defaultFont)
  return { fontPreferences: project.value.fontPreferences.slice(), fonts }
})

useSpxEditorCopilot()

function handleSpriteSelect(spriteId: string | null) {
  if (spriteId == null) return
  editorState.selectSprite(spriteId)
}
</script>
