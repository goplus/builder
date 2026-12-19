<script setup lang="ts">
import type { AccountUser } from '@/apis/account'
import { UIButton } from '@/components/ui'
import AccountAvatar from './AccountAvatar.vue'

defineProps<{
  user: Pick<AccountUser, 'username' | 'displayName' | 'avatar'>
  switching: boolean
  signOutOnSwitch?: boolean
}>()
defineEmits<{ continue: []; switchAccount: [] }>()
</script>
<template>
  <AccountAvatar :src="user.avatar" :initial="user.displayName.trim().charAt(0)" class="size-16 self-center text-2xl" />
  <div class="text-center">
    <h1 class="m-0 text-2xl">{{ user.displayName }}</h1>
    <p class="mt-2 text-text">@{{ user.username }}</p>
  </div>
  <div class="flex flex-col gap-3">
    <UIButton size="large" class="w-full px-2" :disabled="switching" @click="$emit('continue')">
      {{ $t({ en: 'Continue to XBuilder', zh: '继续登录 XBuilder' }) }}
    </UIButton>
    <button
      type="button"
      class="link-boring min-h-8 cursor-pointer self-center border-none bg-transparent p-0 text-base text-text"
      :disabled="switching"
      @click="$emit('switchAccount')"
    >
      {{
        signOutOnSwitch
          ? $t({ en: 'Sign out and switch accounts', zh: '退出并切换账号' })
          : $t({ en: 'Use another account', zh: '使用其他账号' })
      }}
    </button>
  </div>
</template>
