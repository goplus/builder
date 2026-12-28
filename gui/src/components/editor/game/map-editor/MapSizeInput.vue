<script setup lang="ts">
import { debounce } from 'lodash'

import type { GameProject } from '@/models/game/project'
import { defaultMapSize } from '@/models/game/stage'
import { UINumberInput } from '@/components/ui'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'

const props = defineProps<{
  project: GameProject
}>()

const editorState = useEditorState()

const handleWidthChange = debounce((v: number | null) => {
  const action = { name: { en: `Configure map width`, zh: `修改地图宽度` } }
  editorState.history.doAction(action, () => props.project.stage.setMapWidth(v != null ? v : defaultMapSize.width))
}, 300)
const handleHeightChange = debounce((v: number | null) => {
  const action = { name: { en: `Configure map height`, zh: `修改地图高度` } }
  editorState.history.doAction(action, () => props.project.stage.setMapHeight(v != null ? v : defaultMapSize.height))
}, 300)
</script>

<template>
  <div class="flex gap-2">
    <UINumberInput
      v-radar="{ name: 'width-input', desc: 'Input to set map width' }"
      :value="project.stage.mapWidth"
      @update:value="handleWidthChange"
    >
      <template #prefix>{{ $t({ en: 'Width', zh: '宽' }) }}</template>
    </UINumberInput>
    <UINumberInput
      v-radar="{ name: 'height-input', desc: 'Input to set map height' }"
      :value="project.stage.mapHeight"
      @update:value="handleHeightChange"
    >
      <template #prefix>{{ $t({ en: 'Height', zh: '高' }) }}</template>
    </UINumberInput>
  </div>
</template>
