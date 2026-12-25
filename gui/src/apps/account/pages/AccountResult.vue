<script setup lang="ts">
import { UIIcon } from '@/components/ui'
import type { Step } from './account-preview'

defineProps<{ page: Step | 'created'; title: string; compactIcon?: boolean }>()
</script>

<template>
  <UIIcon v-if="page === 'created'" type="success" class="size-16 self-center text-success-main" aria-hidden="true" />
  <UIIcon
    v-else-if="page === 'invalid'"
    type="info"
    class="size-16 self-center text-yellow-main [&_path]:fill-current"
    aria-hidden="true"
  />
  <UIIcon
    v-else-if="page === 'cancelled' || page === 'denied'"
    type="closeCircle"
    class="self-center text-grey-800"
    :class="compactIcon ? 'size-15' : 'size-16'"
    aria-hidden="true"
  />
  <UIIcon v-else-if="page === 'expired'" type="clock" class="size-16 self-center text-yellow-main" aria-hidden="true" />
  <UIIcon
    v-else-if="page === 'offline'"
    type="offline"
    class="self-center text-grey-800"
    :class="compactIcon ? 'size-15' : 'size-16'"
    aria-hidden="true"
  />
  <h1 class="m-0 text-center text-2xl" :class="{ 'flex items-center justify-center gap-2': page === 'wait' }">
    <UIIcon
      v-if="page === 'wait'"
      type="loading"
      class="size-5 shrink-0 text-grey-800 motion-reduce:animate-none!"
      aria-hidden="true"
    />
    {{ title }}
  </h1>
  <slot />
  <div class="flex flex-col gap-3">
    <slot name="actions" />
  </div>
</template>
