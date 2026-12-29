<script setup lang="ts">
import AccountName from './AccountName.vue'
import AccountAvatar from './sign-in/AccountAvatar.vue'

defineProps<{
  compact?: boolean
  inlineDetails?: boolean
  name: string
  username?: string
  userId?: string
  avatarUrl?: string | null
}>()
</script>

<template>
  <div v-if="compact" class="flex items-center justify-center gap-3">
    <AccountAvatar :src="avatarUrl" class="size-10" />
    <AccountName class="text-xl text-title" :text="name" />
  </div>
  <div v-else class="flex flex-wrap items-center gap-3 rounded-lg bg-grey-300 p-3 text-left tablet:p-4">
    <AccountAvatar :src="avatarUrl" class="size-10" />
    <div class="min-w-0 flex-[1_0_5rem] [overflow-wrap:anywhere]">
      <AccountName class="text-xl text-title" :text="name" />
      <div :class="{ 'flex items-baseline gap-x-2': inlineDetails }">
        <AccountName v-if="username" class="text-sm text-text" :text="'@' + username" />
        <slot name="details" />
        <span v-if="userId" class="block shrink-0 text-sm text-hint-1">ID: {{ userId }}</span>
      </div>
    </div>
    <slot />
  </div>
</template>
