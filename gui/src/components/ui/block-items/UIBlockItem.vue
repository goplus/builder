<template>
  <div
    :class="[
      'ui-block-item',
      active && 'ui-block-item-active',
      loading && 'ui-block-item-loading',
      interactive && 'ui-block-item-interactive',
      droppable && `ui-block-item-droppable-${droppable}`,
      `ui-block-item-${size}`
    ]"
  >
    <span
      v-if="loading"
      class="ui-block-item-loading-border"
      role="status"
      :aria-label="$t({ en: 'Loading', zh: '加载中' })"
    ></span>
    <button
      v-if="interactive && buttonLabel != null"
      type="button"
      class="absolute inset-0 rounded-md border-0 bg-transparent cursor-pointer focus-visible:outline-2 focus-visible:outline-primary-main"
      :aria-label="buttonLabel"
      :title="buttonLabel"
      :aria-pressed="active"
    ></button>
    <slot></slot>
  </div>
</template>

<script lang="ts">
import { inject, type InjectionKey, type Ref } from 'vue'

type BlockItemSize = 'medium' | 'large'
const blockItemSizeKey: InjectionKey<Readonly<Ref<BlockItemSize>>> = Symbol('block-item-size')

export function useBlockItemSize() {
  return inject(blockItemSizeKey, null)
}
</script>

<script setup lang="ts">
import { provide, toRef } from 'vue'

/**
 * State for UIBlockItem as a droppable target.
 * - `accept`: the item of current dragging is acceptable
 * - `over`: the acceptable item is currently being dragged over
 */
export type DroppableState = 'accept' | 'over'

const props = withDefaults(
  defineProps<{
    active?: boolean
    loading?: boolean
    size?: BlockItemSize
    interactive?: boolean
    buttonLabel?: string | null
    droppable?: DroppableState | false
  }>(),
  {
    loading: false,
    size: 'medium',
    interactive: true,
    buttonLabel: null,
    droppable: false
  }
)

provide(blockItemSizeKey, toRef(props, 'size'))
</script>

<style scoped>
@property --ui-block-item-loading-angle {
  syntax: '<angle>';
  initial-value: 0deg;
  inherits: false;
}

@layer components {
  .ui-block-item {
    box-sizing: border-box;
    width: var(--block-item-size);
    height: var(--block-item-size);
    flex: 0 0 auto; /* Do not grow or shrink by default */
    display: flex;
    flex-direction: column;
    align-items: center;
    position: relative;
    border-radius: var(--ui-border-radius-md);
    padding: 2px;
    background-color: var(--ui-color-grey-100);
  }

  /*
   * Reserve 2px padding space for stable content layout;
   * draw the visible border with a pseudo element cuz its width changes on active state.
   */
  .ui-block-item::before {
    content: '';
    position: absolute;
    inset: 0;
    border: 1px solid var(--ui-color-grey-400);
    border-radius: inherit;
    pointer-events: none;
  }

  .ui-block-item-loading-border {
    position: absolute;
    inset: 0;
    padding: 2px;
    border-radius: inherit;
    mask:
      linear-gradient(#fff 0 0) content-box,
      linear-gradient(#fff 0 0);
    mask-composite: exclude;
    pointer-events: none;
    background: conic-gradient(
      from var(--ui-block-item-loading-angle, 0deg) at 50% 50%,
      var(--ui-color-primary-200) 100deg,
      var(--ui-color-primary-main) 288deg,
      var(--ui-color-primary-100) 324deg,
      var(--ui-color-primary-200) 360deg
    );
    animation: ui-block-item-loading-progress 3s linear infinite;
  }

  .ui-block-item.ui-block-item-medium {
    --block-item-size: 72px;
  }

  .ui-block-item.ui-block-item-large {
    --block-item-size: 140px;
  }

  .ui-block-item.ui-block-item-interactive {
    cursor: pointer;
  }

  /* About `.drag-and-drop-disable-hover`: see `src/utils/drag-and-drop.ts` */
  .ui-block-item.ui-block-item-interactive:hover:not(.drag-and-drop-disable-hover):not(.ui-block-item-active) {
    background-color: var(--ui-color-grey-300);
  }

  .ui-block-item.ui-block-item-active {
    background-color: var(--ui-color-primary-200);
  }

  .ui-block-item.ui-block-item-active::before {
    border-width: 2px;
    border-color: var(--ui-color-primary-main);
  }

  .ui-block-item.ui-block-item-active.ui-block-item-draggable {
    cursor: grab;
  }

  .ui-block-item.ui-block-item-droppable-accept {
    background-color: var(--ui-color-grey-400);
  }

  .ui-block-item.ui-block-item-droppable-accept::before {
    border-width: 2px;
    border-color: var(--ui-color-grey-400);
  }

  /* Loading ring replaces default/active/droppable-accept borders; droppable-over still wins on hover. */
  .ui-block-item.ui-block-item-loading::before {
    border: none;
  }

  .ui-block-item.ui-block-item-droppable-over {
    animation: droppable-shaking 0.2s ease-in-out 2;
    background-color: var(--ui-color-primary-200);
  }

  .ui-block-item.ui-block-item-droppable-over::before {
    border: 2px solid var(--ui-color-primary-main);
  }

  .ui-block-item.ui-block-item-droppable-over .ui-block-item-loading-border {
    display: none;
  }
}

@keyframes ui-block-item-loading-progress {
  to {
    --ui-block-item-loading-angle: 360deg;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ui-block-item-loading-border {
    animation: none;
  }
}

@keyframes droppable-shaking {
  0% {
    transform: scale(1.07) rotate(0deg);
  }
  25% {
    transform: scale(1.07) rotate(5deg);
  }
  50% {
    transform: scale(1.07) rotate(0deg);
  }
  75% {
    transform: scale(1.07) rotate(-5deg);
  }
  100% {
    transform: scale(1.07) rotate(0deg);
  }
}
</style>
