<script setup lang="ts">
import { computed, ref } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'
import { UIButton } from '@/components/ui'

const props = defineProps<{
  en: boolean
  appName: string
  firstParty?: boolean
  appLogo: string | null
  name: string
  username: string
  avatarUrl?: string | null
  mode: 'first' | 'expanded' | 'covered'
  permissions: { label: string; added?: boolean }[]
  notice: string | null
  allowSwitch: boolean
}>()

const emit = defineEmits<{ approve: []; decline: []; switchAccount: [] }>()

const failedLogo = ref<string | null>(null)
const title = computed(() => {
  const { appName, en, mode } = props
  if (mode === 'covered') return en ? `Continue to ${appName}?` : `继续登录 ${appName} 吗？`
  if (mode === 'expanded') return en ? `${appName} requests more access` : `${appName} 申请更多权限`
  return en ? `Sign in to ${appName} with this account?` : `用这个账号登录 ${appName}？`
})

const signInPrompt = computed(() => props.mode === 'first' && props.firstParty)
const status = computed(() => {
  if (props.mode !== 'expanded') return props.notice
  const unchanged = props.en ? 'Declining won’t revoke existing permissions.' : '拒绝后，原来的权限仍然有效。'
  return props.notice ? [props.notice, unchanged].join(props.en ? ' ' : '') : unchanged
})
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 text-base text-text [overflow-wrap:anywhere] tablet:gap-5">
    <img
      v-if="appLogo != null && appLogo !== '' && appLogo !== failedLogo"
      :src="appLogo"
      alt=""
      class="size-14 self-center object-contain"
      @error="failedLogo = appLogo"
    />
    <h1 tabindex="-1" class="m-0 text-center text-2xl text-balance text-title outline-none">{{ title }}</h1>
    <div class="flex items-center gap-3 rounded-md bg-primary-100 p-3 tablet:p-4">
      <AccountAvatar :src="avatarUrl" class="size-10" />
      <div class="min-w-0 flex-1">
        <p class="text-xl text-title">{{ name }}</p>
        <p class="text-sm text-grey-900">@{{ username }}</p>
      </div>
      <UIButton
        v-if="allowSwitch"
        type="white"
        size="small"
        class="min-h-10 flex-none tablet:min-h-8"
        @click="emit('switchAccount')"
      >
        {{ en ? 'Switch account' : '切换账号' }}
      </UIButton>
    </div>
    <p v-if="signInPrompt && permissions.length === 1 && !permissions[0].added" class="text-center text-balance">
      {{ permissions[0].label }}
    </p>
    <ul v-else-if="mode !== 'covered'" class="m-0 list-disc space-y-2 pl-5">
      <li v-for="permission in permissions" :key="permission.label">
        {{ permission.label }}
        <span
          v-if="permission.added"
          class="ml-1 inline-block rounded-sm bg-primary-100 px-2 text-sm text-primary-700"
          >{{ en ? 'New' : '新增' }}</span
        >
      </li>
    </ul>
    <p v-if="status" role="status" class="text-center text-sm text-balance text-grey-900">{{ status }}</p>
    <div class="flex flex-col gap-5">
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
