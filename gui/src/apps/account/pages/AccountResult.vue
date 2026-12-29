<script setup lang="ts">
import AccountButtonGroup from '@/components/account/AccountButtonGroup.vue'
import { UIIcon } from '@/components/ui'
import type { Step } from './account-preview'

defineProps<{ page: Step | 'created' | 'resuming'; title: string }>()
</script>

<template>
  <header class="relative flex flex-col items-center gap-3">
    <UIIcon v-if="page === 'created'" type="success" class="size-15 self-center text-success-main" aria-hidden="true" />
    <UIIcon
      v-else-if="page === 'invalid'"
      type="info"
      class="size-15 self-center text-yellow-main [&_path]:fill-current"
      aria-hidden="true"
    />
    <UIIcon
      v-else-if="page === 'cancelled' || page === 'denied'"
      type="closeCircle"
      class="size-15 self-center text-hint-1"
      aria-hidden="true"
    />
    <UIIcon
      v-else-if="page === 'expired'"
      type="clock"
      class="size-15 self-center text-yellow-main"
      aria-hidden="true"
    />
    <UIIcon v-else-if="page === 'offline'" type="offline" class="size-15 self-center text-hint-1" aria-hidden="true" />
    <UIIcon
      v-else-if="page === 'resuming'"
      type="loading"
      class="size-15 self-center text-hint-1 motion-reduce:animate-none!"
      aria-hidden="true"
    />
    <h1 class="m-0 text-center text-2xl" :class="{ 'flex items-center justify-center gap-2 px-10': page === 'wait' }">
      <UIIcon
        v-if="page === 'wait'"
        type="loading"
        class="size-5 shrink-0 text-hint-1 motion-reduce:animate-none!"
        aria-hidden="true"
      />
      <span v-if="page === 'wait'" class="min-w-0 wrap-anywhere">{{ title }}</span>
      <template v-else>{{ title }}</template>
    </h1>
    <slot name="menu" />
  </header>
  <slot />
  <AccountButtonGroup>
    <slot name="actions" />
  </AccountButtonGroup>
</template>
