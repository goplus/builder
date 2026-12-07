<script setup lang="ts">
import { computed } from 'vue'
import type { GroupConfig } from 'konva/lib/Group'
import type { Vector2d } from 'konva/lib/types'
import type { Size } from '@/models/common'
import { getPivotMarkerConfigs } from '../pivot-marker'
import { toMapPosition } from './common'

const props = defineProps<{
  /** Sprite pivot in game coordinates (origin at the map center, Y up). */
  position: Vector2d
  mapSize: Size
  mapScale: number
}>()

const config = computed<GroupConfig>(() => ({
  ...toMapPosition(props.position, props.mapSize),
  // Keep the marker a fixed screen size as the map zooms.
  scaleX: 1 / props.mapScale,
  scaleY: 1 / props.mapScale,
  listening: false
}))
const marker = getPivotMarkerConfigs({ interactive: false })
</script>

<template>
  <v-group :config="config">
    <v-group :config="marker.drawingGroup">
      <template v-for="(shape, idx) in marker.shapes" :key="idx">
        <v-circle v-if="shape.kind === 'circle'" :config="shape.config" />
        <v-rect v-else :config="shape.config" />
      </template>
    </v-group>
  </v-group>
</template>
