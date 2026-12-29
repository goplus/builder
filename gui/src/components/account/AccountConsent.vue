<script setup lang="ts">
import AccountNavButton from './sign-in/AccountNavButton.vue'
import AccountButtonGroup from './AccountButtonGroup.vue'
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
  embedded?: boolean
  appLogo: string | null
  name: string
  username: string
  userId?: string
  avatarUrl?: string | null
  mode: 'first' | 'expanded' | 'covered'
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
  const unchanged = props.en ? 'Declining won’t revoke existing permissions.' : '拒绝本次申请，不会影响已授权的权限。'
  return props.notice ? [props.notice, unchanged].join(props.en ? ' ' : '') : unchanged
})
</script>

<template>
  <div
    class="text-base text-text [overflow-wrap:anywhere]"
    :class="embedded ? 'contents' : 'flex min-w-0 flex-col gap-6'"
  >
    <header v-if="!embedded" class="flex flex-col items-center gap-3 text-center">
      <img
        v-if="appLogo != null && appLogo !== '' && appLogo !== failedLogo"
        :src="appLogo"
        alt=""
        class="size-14 self-center object-contain"
        @error="failedLogo = appLogo"
      />
      <h1 tabindex="-1" class="m-0 text-2xl text-balance text-title outline-none">{{ title }}</h1>
    </header>
    <AccountAlert v-if="mode === 'covered' && status" type="info">{{ status }}</AccountAlert>
    <AccountSummary
      inline-details
      :compact="mode === 'covered'"
      :user-id="userId"
      :name="name"
      :username="username"
      :avatar-url="avatarUrl"
    />
    <div v-if="mode !== 'covered' && (permissions.length || status)" class="flex flex-col gap-3">
      <AccountPermissions
        v-if="permissions.length > 0"
        :title="
          (mode === 'expanded' || signInTitle) && !embedded
            ? undefined
            : en
              ? appName + ' requests the following permissions'
              : appName + ' 申请以下权限'
        "
        :en="en"
        :permissions="permissions"
      />
      <AccountAlert v-if="status" plain type="info">{{ status }}</AccountAlert>
    </div>
    <AccountButtonGroup>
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
      <AccountNavButton v-if="mode === 'covered' || signInPrompt" hide-arrow @click="emit('decline')">
        {{ en ? 'Cancel sign-in' : '取消登录' }}
      </AccountNavButton>
      <AccountButton v-else @click="emit('decline')">
        {{ en ? 'Decline' : '拒绝访问' }}
      </AccountButton>
    </AccountButtonGroup>
  </div>
</template>
