<script setup lang="ts">
import { UIButton, UIFullWidthButton } from '@/components/ui'

defineProps<{ signIn?: boolean; primary?: boolean }>()
</script>

<template>
  <!-- Keep the account button's original height unless the label needs a second line. -->
  <UIFullWidthButton
    v-if="signIn"
    :primary="primary"
    class="h-auto! min-h-[50px] px-3! py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 enabled:active:brightness-95"
  >
    <span class="flex items-center justify-center gap-3 text-balance">
      <slot />
    </span>
  </UIFullWidthButton>
  <UIButton
    v-else
    :type="primary ? 'primary' : 'white'"
    size="large"
    class="h-auto min-h-10 w-full px-3 py-1.5 text-balance"
    :class="{ 'enabled:not-focus-visible:border-grey-500': !primary }"
  >
    <slot />
  </UIButton>
</template>
