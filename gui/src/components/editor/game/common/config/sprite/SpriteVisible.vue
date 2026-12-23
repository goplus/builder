<script setup lang="ts">
import { type GameProject } from '@/models/game/project'
import { type Sprite } from '@/models/game/sprite'
import { wrapUpdateHandler } from '../utils'
import { useEditorContext } from '@/components/editor/common/context'

import { UIButtonGroup, UIButtonGroupItem, UIIcon } from '@/components/ui'

const props = defineProps<{
  sprite: Sprite
  project: GameProject
}>()

const editorCtx = useEditorContext()

const spriteContext = () => ({
  sprite: props.sprite,
  history: editorCtx.history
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
