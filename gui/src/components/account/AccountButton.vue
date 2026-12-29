<script setup lang="ts">
import { UIFullWidthButton } from '@/components/ui'

defineProps<{ primary?: boolean; danger?: boolean }>()
</script>

<template>
  <!-- Keep the account button's original height unless the label needs a second line. -->
  <UIFullWidthButton
    :primary="primary"
    :danger="danger"
    class="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
  >
    <span class="flex items-center justify-center gap-3 text-balance">
      <slot />
    </span>
  </UIFullWidthButton>
</template>
