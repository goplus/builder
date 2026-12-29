<script setup lang="ts">
import { UIButton, UIIcon } from '@/components/ui'
defineProps<{ grouped?: boolean }>()
</script>

<template>
  <UIButton
    type="white"
    size="large"
    class="h-auto w-full gap-3 text-left"
    :class="
      grouped
        ? 'min-h-account-option rounded-none border-0 px-3.5 py-1 focus-visible:outline-2! focus-visible:-outline-offset-2 focus-visible:outline-primary-main'
        : ['border-grey-500 px-3 tablet:gap-4 tablet:px-5', $slots.detail ? 'py-4' : 'min-h-account-control py-1']
    "
  >
    <span v-if="$slots.icon" class="grid size-10 shrink-0 place-items-center">
      <slot name="icon" />
    </span>
    <span
      class="min-w-0 flex-1 wrap-anywhere text-xl text-title"
      :class="{ 'flex flex-wrap items-center gap-x-2': grouped && $slots.detail }"
    >
      <slot />
      <small v-if="$slots.detail" class="text-sm text-text" :class="grouped ? 'flex' : 'mt-1 block text-balance'">
        <slot name="detail" />
      </small>
    </span>
    <UIIcon type="arrowRightSmall" class="shrink-0" aria-hidden="true" />
  </UIButton>
</template>
