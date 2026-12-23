<script setup lang="ts">
import { UIFullWidthButton } from '@/components/ui'

defineProps<{ primary?: boolean }>()
</script>

<template>
  <!-- Keep the account button's original height unless the label needs a second line. -->
  <UIFullWidthButton
    :primary="primary"
    class="h-auto! min-h-[50px] px-3! py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 enabled:active:brightness-95"
  >
    <span class="flex items-center justify-center gap-3 text-balance">
      <slot />
    </span>
  </UIFullWidthButton>
</template>
