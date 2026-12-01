<template>
  <component
    :is="as"
    :type="as === 'button' ? 'button' : undefined"
    :disabled="as === 'button' && disabled"
    :href="as === 'a' && !disabled ? href : undefined"
    :class="rootClass"
    @click="handleClick"
  >
    <span v-if="hasSlotIcon" class="h-6 w-6 shrink-0 *:h-full *:w-full" :class="disabled ? 'opacity-50' : null">
      <slot name="icon"></slot>
    </span>
    <slot></slot>
  </component>
</template>

<script setup lang="ts">
import { computed, inject, useSlots } from 'vue'
import { cn, type ClassValue } from '../utils'
import { useDropdown } from '../UIDropdown.vue'
import { ctxKey } from './UIMenu.vue'

const props = withDefaults(
  defineProps<{
    as?: 'div' | 'button' | 'a'
    href?: string
    interactive?: boolean
    disabled?: boolean
    closeOnClick?: boolean
    class?: ClassValue
  }>(),
  {
    as: 'div',
    href: undefined,
    interactive: true,
    disabled: false,
    closeOnClick: true,
    class: undefined
  }
)

const emit = defineEmits<{
  click: [e: MouseEvent]
}>()

const slots = useSlots()
const hasSlotIcon = !!slots['icon']
const ctx = inject(ctxKey)
const dropdownCtrl = useDropdown()

const disabled = computed(() => props.disabled || !!ctx?.disabled)
const rootClass = computed(() => {
  return cn(
    'ui-menu-item',
    ctx?.inGroup ? 'in-group' : null,
    'flex items-center gap-2 rounded-sm px-2 py-2 pr-10 text-grey-1000',
    props.as === 'button' ? 'w-full border-none bg-transparent text-left' : null,
    props.as === 'a' ? 'no-underline' : null,
    disabled.value ? 'cursor-not-allowed text-grey-600' : null,
    !disabled.value && props.interactive ? 'cursor-pointer hover:bg-grey-300' : null,
    props.class
  )
})

function handleClick(e: MouseEvent) {
  if (disabled.value) return
  if (props.closeOnClick) dropdownCtrl?.setVisible(false)
  emit('click', e)
}
</script>

<style scoped>
@layer components {
  .ui-menu-item + .ui-menu-item {
    position: relative;
    margin-top: 13px;
  }

  .ui-menu-item + .ui-menu-item::before {
    content: '';
    position: absolute;
    top: -7px;
    left: 0;
    width: 100%;
    height: 0;
    border-top: 1px solid var(--ui-color-dividing-line-2);
  }

  .ui-menu-item.in-group + .ui-menu-item.in-group {
    margin-top: 0;
  }

  .ui-menu-item.in-group + .ui-menu-item.in-group::before {
    display: none;
  }
}
</style>
