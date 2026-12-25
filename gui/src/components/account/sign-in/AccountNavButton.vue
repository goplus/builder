<script setup lang="ts">
import { UIIcon } from '@/components/ui'

defineProps<{ back?: boolean }>()
</script>

<template>
  <button
    type="button"
    class="link-boring flex min-h-10 w-full cursor-pointer items-center justify-center gap-1 border-none bg-transparent p-0 text-base enabled:not-hover:not-active:text-text disabled:cursor-not-allowed disabled:text-disabled-text"
  >
    <UIIcon v-if="back" type="arrowRightSmall" class="rotate-180" />
    <slot />
    <UIIcon v-if="!back" type="arrowRightSmall" />
  </button>
</template>
