<script setup lang="ts">
import AccountName from './AccountName.vue'
import AccountAvatar from './sign-in/AccountAvatar.vue'

defineProps<{
  compact?: boolean
  name: string
  username?: string
  avatarUrl?: string | null
}>()
</script>

<template>
  <div
    class="flex items-center gap-3"
    :class="compact ? 'justify-center' : 'flex-wrap rounded-lg bg-grey-300 p-3 tablet:p-4'"
  >
    <AccountAvatar :src="avatarUrl" class="size-10" />
    <div class="min-w-0 text-left [overflow-wrap:anywhere]" :class="{ 'flex-[1_0_5rem]': !compact }">
      <AccountName class="text-xl text-title" :text="name" />
      <AccountName v-if="username" class="text-sm text-text" :text="'@' + username" />
      <slot name="details" />
    </div>
    <slot />
  </div>
</template>
