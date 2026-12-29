<script setup lang="ts">
import type { AccountMethod } from '@/components/account/account-method'
import AccountMethodIdentity from '@/components/account/AccountMethodIdentity.vue'
import AccountSection from '@/components/account/AccountSection.vue'
import AccountSummary from '@/components/account/AccountSummary.vue'

defineProps<{
  target?: { id: string; displayName: string; username: string; avatar: string }
  current: boolean
  switching?: boolean
  pending: AccountMethod
  removing?: boolean
  en: boolean
}>()
</script>

<template>
  <div class="flex flex-col gap-6">
    <AccountSection
      v-if="target"
      compact
      :title="
        switching
          ? $t({ zh: '要切换到的账号', en: 'Account to switch to' })
          : current
            ? $t({ zh: '当前账号', en: 'Current account' })
            : $t({ zh: '目标账号', en: 'Target account' })
      "
    >
      <AccountSummary
        inline-details
        :name="target.displayName"
        :username="target.username"
        :avatar-url="target.avatar"
        :user-id="target.id"
      />
    </AccountSection>
    <AccountSection
      compact
      :title="
        removing
          ? $t({ zh: '待解绑的第三方账号', en: 'Third-party account to unlink' })
          : $t({ zh: '待绑定的第三方账号', en: 'Third-party account to link' })
      "
    >
      <AccountMethodIdentity summary :method="pending" :en="en" :pending="!removing" />
    </AccountSection>
  </div>
</template>
