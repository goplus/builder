<script lang="ts" setup>
import { UIBlockItem } from '@/components/ui'

withDefaults(
  defineProps<{
    active?: boolean
    /** If loading is true, it means a task is in progress; if loading is false, it means it is waiting for user action. */
    loading?: boolean
    /** highlight will highlight the placeholder. */
    highlight?: boolean
    placeholder: string
  }>(),
  {
    active: false,
    loading: false,
    highlight: false
  }
)
</script>

<template>
  <UIBlockItem class="gen-item" :class="{ highlight, active }" :active="active" :loading="loading" size="medium">
    <div class="preview-wrapper">
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-if="$slots.preview == null" class="placeholder" v-html="placeholder"></div>
      <slot v-else name="preview"></slot>
    </div>
    <slot></slot>
    <div v-if="$slots.operations != null" class="operations">
      <slot name="operations"></slot>
    </div>
  </UIBlockItem>
</template>

<style scoped>
.gen-item.highlight .placeholder {
  color: var(--ui-color-primary-main);
}

.gen-item .preview-wrapper {
  margin-bottom: 5px;
  height: 41px;
  width: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.gen-item .placeholder {
  width: 24px;
  height: 24px;
  color: var(--ui-color-grey-700);
}

/* Keep operations visible on touch devices, where they can not be revealed by hovering. */
@media (hover: hover) {
  .gen-item:not(:hover) .operations:not(:has([data-open])) {
    visibility: hidden;
  }
}
</style>
