<script setup lang="ts">
import AccountButtonGroup from '../AccountButtonGroup.vue'
import type { AccountUser } from '@/apis/account'
import AccountSummary from '../AccountSummary.vue'
import AccountButton from '../AccountButton.vue'

withDefaults(
  defineProps<{
    user: Pick<AccountUser, 'username' | 'displayName' | 'avatar'>
    compact?: boolean
    appName?: string
    switching: boolean
    signOutOnSwitch?: boolean
  }>(),
  { compact: true, appName: 'XBuilder' }
)
defineEmits<{ continue: []; switchAccount: [] }>()
</script>
<template>
  <AccountSummary :compact="compact" :name="user.displayName" :username="user.username" :avatar-url="user.avatar" />
  <AccountButtonGroup>
    <AccountButton primary :disabled="switching" @click="$emit('continue')">
      {{ $t({ en: 'Continue to ' + appName, zh: '继续登录 ' + appName }) }}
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
