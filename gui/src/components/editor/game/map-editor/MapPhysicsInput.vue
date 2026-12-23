<script setup lang="ts">
import type { GameProject } from '@/models/game/project'
import type { Physics } from '@/models/game/stage'

import { UISwitch } from '@/components/ui'
import { useEditorContext } from '@/components/editor/common/context'

const props = defineProps<{
  project: GameProject
}>()

const editorCtx = useEditorContext()

function applyPhysicsProps(physics: Partial<Physics>) {
  const oldPhysics = props.project.stage.physics
  props.project.stage.setPhysics({ ...oldPhysics, ...physics })
}

const handlePhysicsEnabledChange = (v: boolean) => {
  editorCtx.history.doAction(
    { name: { en: `Configure map physics ${v ? 'enable' : 'disable'}`, zh: `修改地图物理特性${v ? '启用' : '禁用'}` } },
    () => applyPhysicsProps({ enabled: v })
  )
}
</script>

<template>
  <UISwitch
    v-radar="{ name: 'physics-input', desc: 'Input to set map physics' }"
    :value="project.stage.physics?.enabled"
    @update:value="handlePhysicsEnabledChange"
  />
</template>
