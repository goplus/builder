<script setup lang="ts">
import type { AccountSummary } from '@/apis/account/interactions'

defineProps<{ account: AccountSummary; label?: string }>()
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <div
      class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-xl font-semibold text-primary-700"
    >
      <img
        v-if="/^https?:\/\//.test(account.avatar)"
        referrerpolicy="no-referrer"
        :src="account.avatar"
        alt=""
        class="size-full object-cover"
      />
      <span v-else>{{ account.username.charAt(0).toUpperCase() }}</span>
    </div>
    <div class="min-w-0">
      <div v-if="label != null" class="text-sm text-grey-800">{{ label }}</div>
      <bdi class="block text-lg font-semibold text-title">{{ account.displayName }}</bdi>
      <div class="text-grey-900">@{{ account.username }}</div>
      <slot />
    </div>
  </div>
</template>
