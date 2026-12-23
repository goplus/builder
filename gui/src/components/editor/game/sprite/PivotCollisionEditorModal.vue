<script setup lang="ts">
import type { History } from '@/components/editor/common/history'
import type { Sprite } from '@/models/game/sprite'
import { useModalSignal, UIFormDialog } from '@/components/ui'
import PivotCollisionEditor from './pivot-collision-editor/PivotCollisionEditor.vue'

const props = defineProps<{
  history: History
  sprite: Sprite
  collisionEditingEnabled: boolean
  visible: boolean
}>()

const signal = useModalSignal(props)
const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()
</script>

<template>
  <UIFormDialog
    :radar="{
      name: collisionEditingEnabled ? 'sprite-pivot-collision-modal' : 'sprite-pivot-modal',
      desc: `Modal for editing sprite pivot${collisionEditingEnabled ? ' and collision ' : ' '}settings.`
    }"
    style="width: 712px"
    :title="
      $t({
        en: `Sprite pivot${collisionEditingEnabled ? ' and collision ' : ' '}editor`,
        zh: `精灵参考点${collisionEditingEnabled ? '和碰撞体' : ''}编辑器`
      })
    "
    :visible="visible"
    @update:visible="emit('cancelled')"
  >
    <PivotCollisionEditor
      :history="history"
      :signal="signal"
      style="height: 456px"
      :sprite="sprite"
      :collision-editing-enabled="collisionEditingEnabled"
      @update-success="emit('resolved')"
    />
  </UIFormDialog>
</template>
