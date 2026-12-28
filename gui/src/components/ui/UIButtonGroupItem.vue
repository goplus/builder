<template>
  <div
    role="button"
    :aria-pressed="isActive"
    :aria-disabled="disabled || undefined"
    tabindex="0"
    :class="rootClass"
    @click="handleClick"
    @keydown.enter.prevent="handleClick"
    @keydown.space.prevent="handleClick"
  >
    <slot></slot>
  </div>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue'

import { cn, type ClassValue } from './utils'
import {
  selectedValueInjectionKey,
  typeInjectionKey,
  updateValueInjectionKey,
  variantInjectionKey
} from './UIButtonGroup.vue'

const props = withDefaults(
  defineProps<{
    value: string
    disabled?: boolean
    class?: ClassValue
  }>(),
  {
    disabled: false,
    class: undefined
  }
)

const selectedValue = inject(selectedValueInjectionKey)
const updateValue = inject(updateValueInjectionKey)
const type = inject(typeInjectionKey, () => 'icon')
const variant = inject(variantInjectionKey, () => 'primary')

const isActive = computed(() => selectedValue?.() === props.value)

const styles = {
  primary: {
    base: 'h-full',
    default: 'bg-grey-300 text-grey-1000',
    active: 'bg-primary-200 text-primary-400',
    text: 'px-3',
    icon: 'w-8'
  },
  secondary: {
    base: 'h-7',
    default: 'text-grey-800 hover:text-grey-1000',
    active: 'rounded-[calc(var(--ui-border-radius-md)-2px)] bg-grey-100 text-grey-1000 shadow-control',
    text: 'px-3',
    icon: 'w-9'
  }
}

const rootClass = computed(() =>
  cn(
    'flex items-center justify-center transition-colors',
    styles[variant()].base,
    styles[variant()][isActive.value ? 'active' : 'default'],
    styles[variant()][type()],
    isActive.value ? 'cursor-default' : 'cursor-pointer',
    props.disabled && 'cursor-not-allowed text-disabled-text hover:text-disabled-text',
    props.class
  )
)

const handleClick = () => {
  if (!isActive.value && !props.disabled) {
    updateValue?.(props.value)
  }
}
</script>
