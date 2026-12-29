<script setup lang="ts">
import AccountButtonGroup from '../AccountButtonGroup.vue'
import type { AccountUser } from '@/apis/account'
import AccountSummary from '../AccountSummary.vue'
import AccountButton from '../AccountButton.vue'
import AccountAvatar from './AccountAvatar.vue'

defineProps<{
  user: Pick<AccountUser, 'username' | 'displayName' | 'avatar'>
  compact?: boolean
  userId?: string
  appName?: string
  switching: boolean
  signOutOnSwitch?: boolean
}>()
defineEmits<{ continue: []; switchAccount: [] }>()
</script>
<template>
  <AccountSummary
    v-if="userId || compact"
    :compact="compact"
    :user-id="userId"
    :name="user.displayName"
    :username="user.username"
    :avatar-url="user.avatar"
  />
  <div v-else class="flex items-center justify-center gap-3">
    <AccountAvatar :src="user.avatar" class="size-10" />
    <div class="min-w-0">
      <div class="text-xl text-title">{{ user.displayName }}</div>
      <div class="text-sm text-text">@{{ user.username }}</div>
    </div>
  </div>
  <AccountButtonGroup>
    <AccountButton primary :disabled="switching" @click="$emit('continue')">
      {{ $t({ en: 'Continue to ' + (appName ?? 'XBuilder'), zh: '继续登录 ' + (appName ?? 'XBuilder') }) }}
    </AccountButton>
    <AccountButton :disabled="switching" @click="$emit('switchAccount')">
      {{
        signOutOnSwitch
          ? $t({ en: 'Sign out and switch accounts', zh: '退出并切换账号' })
          : $t({ en: 'Use another account', zh: '使用其他账号' })
      }}
    </AccountButton>
    <slot name="cancel" />
  </AccountButtonGroup>
</template>
