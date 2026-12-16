<template>
  <div :class="rootClass">
    <span class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" :title="title">
      <slot></slot>
    </span>
    <slot v-if="slots.suffix != null" name="suffix"></slot>
  </div>
</template>
<script setup lang="ts">
import { computed, useSlots } from 'vue'
import { cn, type ClassValue } from '../utils'
import { useBlockItemSize } from './UIBlockItem.vue'

const props = defineProps<{
  class?: ClassValue
  title: string
}>()

const slots = useSlots()
const size = useBlockItemSize()
const rootClass = computed(() =>
  cn(
    'w-full flex items-center text-center text-title',
    size?.value === 'large' ? 'h-5 gap-2 px-1.5 text-sm' : 'h-5.5 gap-0.5 px-1 text-2xs',
    props.class
  )
)
</script>
