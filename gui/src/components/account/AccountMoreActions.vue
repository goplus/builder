<script setup lang="ts">
import { UIButton, UIDropdown, UIIcon, UIMenu } from '@/components/ui'

defineProps<{ visible: boolean }>()
defineEmits<{ 'update:visible': [boolean] }>()
</script>

<template>
  <div class="absolute top-0 right-0 flex h-7 items-center">
    <UIDropdown
      trigger="click"
      placement="bottom-end"
      :visible="visible"
      @update:visible="$emit('update:visible', $event)"
    >
      <template #trigger>
        <UIButton
          type="neutral"
          shape="square"
          class="more-actions"
          :aria-expanded="visible"
          :aria-label="$t({ zh: '更多操作', en: 'More options' })"
          :title="$t({ zh: '更多操作', en: 'More options' })"
          ><UIIcon type="more"
        /></UIButton>
      </template>
      <UIMenu><slot /></UIMenu>
    </UIDropdown>
  </div>
</template>

<style scoped>
.more-actions {
  background-color: transparent;
  border-color: transparent;
}

.more-actions:hover,
.more-actions:active,
.more-actions[aria-expanded='true'] {
  background-color: var(--ui-color-grey-300);
}

.more-actions:focus-visible {
  border-color: var(--ui-button-focus-border-color);
}
</style>
