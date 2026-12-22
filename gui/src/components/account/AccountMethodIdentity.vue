<script setup lang="ts">
import dayjs from 'dayjs'
import { computed, ref } from 'vue'

import user from '@/components/account/sign-in/password-section/user.svg'

import type { AccountMethod } from './account-method'

const props = defineProps<{
  method: AccountMethod
  en: boolean
  icon?: string
  retained?: boolean
}>()

const failedAvatar = ref<string | null>(null)
const provider = computed(() => (props.en && props.method.provider === '微信' ? 'WeChat' : props.method.provider))
const status = computed(() => {
  if (!props.method.enabled) return props.en ? 'Disabled' : '已停用'
  if (props.retained) return props.en ? 'Available' : '可登录'
  return null
})
const linkedAt = computed(() => {
  const date = dayjs(props.method.boundAt)
  if (!props.method.boundAt || !date.isValid()) return null
  return date.format(props.method.boundAt.length > 10 ? 'YYYY-MM-DD HH:mm' : 'YYYY-MM-DD')
})
const dateLabel = computed(() => {
  if (!linkedAt.value) return props.en ? 'Link date unavailable' : '绑定时间未知'
  return props.en ? 'Linked on' : '绑定于'
})
</script>

<template>
  <div class="flex items-center gap-3 text-left text-text">
    <span class="flex size-10 flex-none items-center justify-center">
      <img
        v-if="method.avatar && method.avatar !== failedAvatar"
        :src="method.avatar"
        alt=""
        class="size-8 rounded-full object-cover"
        @error="failedAvatar = method.avatar"
      />
      <img v-else :src="icon || user" alt="" class="size-6 object-contain" />
    </span>
    <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <div class="flex flex-wrap items-baseline gap-x-2">
        <span class="text-base text-title">{{ provider }}</span>
        <span v-if="method.nickname" class="text-sm">{{ method.nickname }}</span>
        <span
          v-if="status != null"
          class="rounded-sm px-1.5 text-xs"
          :class="method.enabled ? 'bg-primary-100 text-primary-700' : 'bg-grey-300'"
          >{{ status }}</span
        >
      </div>
      <div class="text-sm text-grey-900">
        {{ dateLabel }} <span v-if="linkedAt" class="inline-block">{{ linkedAt }}</span>
      </div>
    </div>
    <slot :label="[provider, method.nickname, dateLabel, linkedAt].filter(Boolean).join(' ')" />
  </div>
</template>
