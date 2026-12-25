<script setup lang="ts">
import { computed, ref } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import AccountSummary from '@/components/account/AccountSummary.vue'
import AccountPermissions, { type AccountPermission } from './AccountPermissions.vue'
import AccountAlert from './AccountAlert.vue'

const props = defineProps<{
  en: boolean
  appName: string
  signInTitle?: string
  firstParty?: boolean
  appLogo: string | null
  name: string
  username: string
  userId?: string
  avatarUrl?: string | null
  mode: 'first' | 'expanded' | 'covered'
  permissionsTitle?: string
  permissions: AccountPermission[]
  notice: string | null
}>()

const emit = defineEmits<{ approve: []; decline: [] }>()

const failedLogo = ref<string | null>(null)
const title = computed(() => {
  const { appName, en, mode } = props
  if (mode === 'covered') return en ? `Continue to ${appName}?` : `继续登录 ${appName} 吗？`
  if (mode === 'expanded') return en ? `${appName} requests more access` : `${appName} 申请更多权限`
  if (props.signInTitle) return props.signInTitle
  return en ? `Sign in to ${appName} with this account?` : `用这个账号登录 ${appName}？`
})

const signInPrompt = computed(() => props.mode === 'first' && props.firstParty)
const status = computed(() => {
  if (props.mode !== 'expanded') return props.notice
  const unchanged = props.en ? 'Declining won’t revoke existing permissions.' : '拒绝本次申请，不会影响已授予的权限。'
  return props.notice ? [props.notice, unchanged].join(props.en ? ' ' : '') : unchanged
})
</script>

<template>
  <div class="flex min-w-0 flex-col gap-6 text-base text-text [overflow-wrap:anywhere]">
    <img
      v-if="appLogo != null && appLogo !== '' && appLogo !== failedLogo"
      :src="appLogo"
      alt=""
      class="size-14 self-center object-contain"
      @error="failedLogo = appLogo"
    />
    <h1 tabindex="-1" class="m-0 text-center text-2xl text-balance text-title outline-none">{{ title }}</h1>
    <AccountSummary :user-id="userId" :name="name" :username="username" :avatar-url="avatarUrl" />
    <AccountPermissions
      v-if="mode !== 'covered' && permissions.length > 0"
      :title="permissionsTitle ?? (en ? appName + ' requests the following permissions' : appName + ' 申请以下权限')"
      :en="en"
      :permissions="permissions"
    />
    <AccountAlert v-if="status" type="info">{{ status }}</AccountAlert>
    <div class="flex flex-col gap-3">
      <AccountButton primary @click="emit('approve')">
        {{
          mode === 'covered'
            ? en
              ? 'Continue'
              : '继续登录'
            : signInPrompt
              ? en
                ? 'Allow and sign in'
                : '允许并登录'
              : en
                ? 'Allow access'
                : '允许访问'
        }}
      </AccountButton>
      <AccountButton @click="emit('decline')">
        {{
          mode === 'covered'
            ? en
              ? 'Cancel'
              : '取消'
            : signInPrompt
              ? en
                ? 'Not now'
                : '暂不登录'
              : en
                ? 'Decline'
                : '拒绝访问'
        }}
      </AccountButton>
    </div>
  </div>
</template>
