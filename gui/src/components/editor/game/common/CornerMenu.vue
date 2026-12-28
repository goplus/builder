<script setup lang="ts">
import { ref } from 'vue'
import { UIDropdown, UICornerIcon, UIMenu } from '@/components/ui'

const open = ref(false)
</script>

<template>
  <UIDropdown v-model:visible="open" trigger="click">
    <template #trigger>
      <UICornerIcon
        v-radar="{ name: 'options-button', desc: 'Click to view more options (save to asset library, remove, etc.)' }"
        class="z-1"
        :data-open="open || undefined"
        type="more"
      />
    </template>
    <UIMenu>
      <slot></slot>
    </UIMenu>
  </UIDropdown>
</template>
