<script setup lang="ts">
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import 'overlayscrollbars/overlayscrollbars.css'
</script>

<template>
  <OverlayScrollbarsComponent
    class="ui-scroll-area"
    :options="{ overflow: { x: 'hidden' }, scrollbars: { clickScroll: 'instant' } }"
  >
    <slot></slot>
  </OverlayScrollbarsComponent>
</template>

<style scoped>
.ui-scroll-area {
  isolation: isolate;
}

/* Let raised controls inside the viewport take precedence over the scrollbar. */
.ui-scroll-area > :deep([data-overlayscrollbars-viewport]) {
  z-index: auto;
}

.ui-scroll-area > :deep(.os-scrollbar) {
  --os-size: 8px;
  --os-handle-interactive-area-offset: 0px;
  --os-handle-bg: var(--ui-color-grey-700);
  --os-handle-bg-hover: var(--ui-color-grey-800);
  --os-handle-bg-active: var(--ui-color-grey-900);
}
</style>
