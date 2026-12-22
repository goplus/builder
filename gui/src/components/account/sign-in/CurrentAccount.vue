<script setup lang="ts">
import type { AccountUser } from '@/apis/account'
import AccountButton from '../AccountButton.vue'
import AccountAvatar from './AccountAvatar.vue'

defineProps<{
  user: Pick<AccountUser, 'username' | 'displayName' | 'avatar'>
  switching: boolean
  signOutOnSwitch?: boolean
}>()
defineEmits<{ continue: []; switchAccount: [] }>()
</script>
<template>
  <div class="flex items-center justify-center gap-3">
    <AccountAvatar :src="user.avatar" class="size-10" />
    <div class="min-w-0">
      <div class="text-xl text-title">{{ user.displayName }}</div>
      <div class="text-sm text-text">@{{ user.username }}</div>
    </div>
  </div>
  <div class="flex flex-col gap-3">
    <AccountButton sign-in primary :disabled="switching" @click="$emit('continue')">
      {{ $t({ en: 'Continue to XBuilder', zh: '继续登录 XBuilder' }) }}
    </AccountButton>
    <AccountButton sign-in :disabled="switching" @click="$emit('switchAccount')">
      {{
        signOutOnSwitch
          ? $t({ en: 'Sign out and switch accounts', zh: '退出并切换账号' })
          : $t({ en: 'Use another account', zh: '使用其他账号' })
      }}
    </AccountButton>
  </div>
</template>
