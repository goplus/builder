<script setup lang="ts">
import { type GameProject } from '@/models/game/project'
import { type Sprite } from '@/models/game/sprite'
import { UIButtonGroup, UIButtonGroupItem, UIIcon } from '@/components/ui'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'

import { wrapUpdateHandler } from '../utils'

const props = defineProps<{
  sprite: Sprite
  project: GameProject
}>()

const editorState = useEditorState()

const spriteContext = () => ({
  sprite: props.sprite,
  history: editorState.history
})

const handleVisibleUpdate = wrapUpdateHandler(
  (visible: boolean) => props.sprite.setVisible(visible),
  spriteContext,
  false
)
</script>

<template>
  <UIButtonGroup
    v-radar="{ name: 'visibility-control', desc: 'Control to toggle sprite visibility' }"
    :value="sprite.visible ? 'visible' : 'hidden'"
    @update:value="(v) => handleVisibleUpdate(v === 'visible')"
  >
    <UIButtonGroupItem value="visible">
      <UIIcon type="eye" />
    </UIButtonGroupItem>
    <UIButtonGroupItem value="hidden">
      <UIIcon type="eyeSlash" />
    </UIButtonGroupItem>
  </UIButtonGroup>
</template>
