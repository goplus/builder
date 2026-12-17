<script setup lang="ts">
import { UIDropdown, UICornerIcon, UIMenu, type ClassValue } from '@/components/ui'

defineProps<{ triggerClass?: ClassValue }>()
</script>

<template>
  <UIDropdown trigger="click">
    <template #trigger>
      <UICornerIcon
        v-radar="{ name: 'options-button', desc: 'Click to view more options (save to asset library, remove, etc.)' }"
        :class="triggerClass"
        type="more"
      />
    </template>
    <UIMenu>
      <slot></slot>
    </UIMenu>
  </UIDropdown>
</template>
