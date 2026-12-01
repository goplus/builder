<script setup lang="ts">
import { ref } from 'vue'
import { UIDropdown, UIIcon } from '@/components/ui'
import type { RadarNodeMeta } from '@/utils/radar'

defineProps<{
  triggerRadar: RadarNodeMeta
}>()
const visible = ref(false)
</script>

<template>
  <UIDropdown v-model:visible="visible" trigger="click" placement="bottom-start">
    <template #trigger>
      <button
        v-radar="triggerRadar"
        type="button"
        :aria-expanded="visible"
        class="h-full flex cursor-pointer items-center border-0 bg-transparent px-3 text-inherit hover:bg-grey-400"
      >
        <slot name="trigger"></slot>
        <UIIcon type="arrowMini" class="w-2 ml-1" />
      </button>
    </template>
    <slot></slot>
  </UIDropdown>
</template>
