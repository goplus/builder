<script setup lang="ts">
import { computed, ref } from 'vue'

import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'
import { UIButton } from '@/components/ui'

const props = defineProps<{
  en: boolean
  appName: string
  appLogo: string | null
  name: string
  username: string
  avatar: string
  avatarUrl?: string | null
  mode: 'first' | 'expanded' | 'covered'
  permissions: string[]
  notice: string | null
  allowSwitch: boolean
}>()

const emit = defineEmits<{ approve: []; decline: []; switchAccount: [] }>()

const failedLogo = ref<string | null>(null)
const title = computed(() => {
  const { appName, en, mode } = props
  if (mode === 'covered') return en ? `Continue to ${appName}?` : `继续访问 ${appName}？`
  if (mode === 'expanded') return en ? `${appName} requests more access` : `${appName} 申请更多权限`
  return en ? `Allow ${appName} access?` : `允许 ${appName} 访问吗？`
})

const status = computed(() => {
  const { en, mode, notice } = props
  if (notice == null || notice === '') {
    if (mode !== 'expanded') return null
    return en ? 'Declining won’t revoke existing permissions.' : '拒绝本次请求不会撤销已有授权。'
  }
  if (mode === 'covered')
    return en ? `${notice} Canceling won’t undo this change.` : `${notice}取消访问不会撤销这项操作。`
  if (mode === 'expanded') {
    return en
      ? `${notice} Declining won’t undo this change or revoke existing permissions.`
      : `${notice}拒绝访问不会撤销这项操作或已有授权。`
  }
  return en ? `${notice} Declining won’t undo this change.` : `${notice}拒绝访问不会撤销这项操作。`
})
</script>

<template>
  <div class="flex min-w-0 flex-col gap-5 text-base text-text [overflow-wrap:anywhere] tablet:gap-6">
    <img
      v-if="appLogo != null && appLogo !== '' && appLogo !== failedLogo"
      :src="appLogo"
      alt=""
      class="size-14 self-center object-contain"
      @error="failedLogo = appLogo"
    />
    <h1 tabindex="-1" class="m-0 text-center text-2xl text-title outline-none">{{ title }}</h1>
    <div class="flex items-center gap-3 rounded-md bg-primary-100 p-3 tablet:p-4">
      <AccountAvatar :src="avatarUrl" :initial="avatar" class="size-10" />
      <div class="min-w-0 flex-1">
        <p class="text-xl text-title">{{ name }}</p>
        <p class="text-sm text-grey-900">@{{ username }}</p>
      </div>
      <button
        v-if="allowSwitch"
        type="button"
        class="link-boring min-h-8 flex-none cursor-pointer border-none bg-transparent p-0 text-base text-text"
        @click="emit('switchAccount')"
      >
        {{ en ? 'Switch account' : '切换账号' }}
      </button>
    </div>
    <div v-if="mode !== 'covered'">
      <p v-if="mode === 'expanded'" class="mb-2 text-title">
        {{ en ? 'All requested permissions' : '本次申请的全部权限' }}
      </p>
      <ul class="m-0 list-disc space-y-2 pl-5">
        <li v-for="permission in permissions" :key="permission">{{ permission }}</li>
      </ul>
    </div>
    <p v-if="status != null" role="status" class="text-sm text-grey-900">{{ status }}</p>
    <div class="flex flex-col gap-3">
      <UIButton type="primary" size="large" class="w-full px-2" @click="emit('approve')">
        {{ mode === 'covered' ? (en ? 'Continue' : '继续访问') : en ? 'Allow access' : '允许访问' }}
      </UIButton>
      <button
        type="button"
        class="link-boring min-h-8 cursor-pointer self-center border-none bg-transparent p-0 text-base text-text"
        @click="emit('decline')"
      >
        {{ mode === 'covered' ? (en ? 'Cancel' : '取消') : en ? 'Decline' : '拒绝访问' }}
      </button>
    </div>
  </div>
</template>
