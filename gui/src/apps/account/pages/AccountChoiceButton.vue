<script setup lang="ts">
import { UIButton, UIIcon } from '@/components/ui'
</script>

<template>
  <UIButton
    type="white"
    size="large"
    class="h-auto w-full gap-3 border-grey-500 px-3 text-left tablet:gap-4 tablet:px-5"
    :class="$slots.detail ? 'py-4' : 'min-h-[50px] py-1'"
  >
    <span class="grid size-10 shrink-0 place-items-center">
      <slot name="icon" />
    </span>
    <span class="min-w-0 flex-1 wrap-anywhere text-xl text-title">
      <slot />
      <small v-if="$slots.detail" class="mt-1 block text-sm text-balance text-text">
        <slot name="detail" />
      </small>
    </span>
    <UIIcon type="arrowRightSmall" class="shrink-0" aria-hidden="true" />
  </UIButton>
</template>
