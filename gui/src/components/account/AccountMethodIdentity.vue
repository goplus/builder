<script setup lang="ts">
import dayjs from 'dayjs'
import { computed } from 'vue'

import AccountAvatar from './sign-in/AccountAvatar.vue'
import AccountSummary from './AccountSummary.vue'
import AccountName from './AccountName.vue'
import type { AccountMethod } from './account-method'

const props = defineProps<{
  method: AccountMethod
  en: boolean
  card?: boolean
  retained?: boolean
  pending?: boolean
}>()

const provider = computed(() => (props.en && props.method.provider === '微信' ? 'WeChat' : props.method.provider))
const status = computed(() => {
  if (props.pending) return null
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
  <AccountSummary v-if="pending || card" :name="provider" :avatar-url="method.avatar">
    <template #details>
      <AccountName v-if="method.nickname" class="text-sm text-grey-900" :text="method.nickname" />
      <div v-if="!pending" class="text-sm text-hint-1">
        {{ dateLabel }} <span v-if="linkedAt" class="inline-block">{{ linkedAt }}</span>
      </div>
    </template>
    <span v-if="status" class="rounded-sm bg-grey-300 px-1.5 text-xs">{{ status }}</span>
  </AccountSummary>
  <div v-else class="flex items-center gap-3 text-left text-text">
    <AccountAvatar :src="method.avatar" class="size-10" />
    <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <div class="flex flex-wrap items-baseline gap-x-2">
        <span class="text-base text-title">{{ provider }}</span>
        <AccountName v-if="method.nickname" class="max-w-full text-sm" :text="method.nickname" />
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
