<script setup lang="ts">
import { shallowRef } from 'vue'
import type { OverlayScrollbars } from 'overlayscrollbars'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import 'overlayscrollbars/overlayscrollbars.css'

defineProps<{ horizontal?: boolean }>()

const viewport = shallowRef<HTMLElement | null>(null)
function handleInitialized(instance: OverlayScrollbars) {
  viewport.value = instance.elements().viewport
}
defineExpose({ viewport })
</script>

<template>
  <OverlayScrollbarsComponent
    class="ui-scroll-area"
    :options="{ overflow: { x: horizontal ? 'scroll' : 'hidden' }, scrollbars: { clickScroll: 'instant' } }"
    @os-initialized="handleInitialized"
  >
    <slot></slot>
  </OverlayScrollbarsComponent>
</template>

<style scoped>
.ui-scroll-area > :deep(.os-scrollbar) {
  --os-size: 8px;
  --os-handle-interactive-area-offset: 0px;
  --os-handle-bg: var(--ui-color-grey-700);
  --os-handle-bg-hover: var(--ui-color-grey-800);
  --os-handle-bg-active: var(--ui-color-grey-900);
}
</style>
