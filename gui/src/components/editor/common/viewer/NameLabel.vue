<script setup lang="ts">
import { computed } from 'vue'
import type { LabelConfig } from 'konva/lib/shapes/Label'
import type { IRect } from 'konva/lib/types'
import type { KonvaEventObject } from 'konva/lib/Node'

import { cancelBubble } from './common'

export interface LabelTarget {
  getName(): string
  /** Bounds in the label's parent coordinate system, or null when the target is hidden or unavailable. */
  getBounds(): IRect | null
}

const props = defineProps<{
  /** In the stage preview, target bounds use map-layer local coordinates (origin at the top left, Y down). */
  target: LabelTarget
  mapScale: number
}>()

const emit = defineEmits<{
  click: [name: string]
  mouseenter: []
  mouseleave: []
}>()

const config = computed<LabelConfig | null>(() => {
  const bounds = props.target.getBounds()
  if (bounds == null) return null
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height,
    // Keep the label a fixed screen size as the map zooms.
    scaleX: 1 / props.mapScale,
    scaleY: 1 / props.mapScale
  }
})

function handleClick(e: KonvaEventObject<MouseEvent>) {
  cancelBubble(e)
  emit('click', props.target.getName())
}
</script>

<template>
  <v-label
    v-if="config != null"
    :config="config"
    @mouseenter="emit('mouseenter')"
    @mouseleave="emit('mouseleave')"
    @click="handleClick"
  >
    <!-- A zero-size upward pointer anchors the tag at its top center. -->
    <v-tag :config="{ pointerDirection: 'up', fill: 'rgba(0, 0, 0, 0.3)', cornerRadius: 4 }" />
    <v-text
      :config="{
        text: target.getName(),
        offsetY: -1,
        padding: 6,
        height: 20,
        verticalAlign: 'middle',
        fontFamily: 'Inter',
        fontSize: 12,
        fill: '#fff'
      }"
    />
  </v-label>
</template>
