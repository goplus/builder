<script setup lang="ts">
import AccountName from './AccountName.vue'
import AccountAvatar from './sign-in/AccountAvatar.vue'

defineProps<{ name: string; username?: string; userId?: string; avatarUrl?: string | null }>()
</script>

<template>
  <div class="flex flex-wrap items-center gap-3 rounded-lg bg-grey-300 p-3 text-left tablet:p-4">
    <AccountAvatar :src="avatarUrl" class="size-10" />
    <div class="min-w-0 flex-[1_0_5rem] [overflow-wrap:anywhere]">
      <AccountName class="text-xl text-title" :text="name" />
      <AccountName v-if="username" class="text-sm text-grey-900" :text="'@' + username" />
      <slot name="details" />
      <span v-if="userId" class="block text-sm text-hint-1">ID: {{ userId }}</span>
    </div>
    <slot />
  </div>
</template>
