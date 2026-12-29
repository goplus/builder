<script setup lang="ts">
import AccountStatusTag from './AccountStatusTag.vue'
import dayjs from 'dayjs'
import { computed } from 'vue'

import AccountProviderLabel from './AccountProviderLabel.vue'
import AccountSummary from './AccountSummary.vue'
import AccountAvatar from './sign-in/AccountAvatar.vue'
import AccountName from './AccountName.vue'
import type { AccountMethod } from './account-method'

const props = defineProps<{
  method: AccountMethod
  en: boolean
  card?: boolean
  summary?: boolean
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
  <AccountSummary v-if="summary" :name="method.nickname || provider" :avatar-url="method.avatar">
    <template #details>
      <div class="flex flex-wrap items-baseline gap-x-2 text-sm text-text">
        <span v-if="method.nickname">{{ provider }}</span>
        <span v-if="!pending">{{ dateLabel }} {{ linkedAt }}</span>
        <AccountStatusTag v-if="status" :muted="!method.enabled">{{ status }}</AccountStatusTag>
      </div>
    </template>
  </AccountSummary>
  <div v-else class="flex items-center gap-3 text-left text-text" :class="{ 'rounded-lg bg-grey-300 px-4 py-3': card }">
    <AccountAvatar :src="method.avatar" class="size-10" />
    <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <div class="flex flex-wrap items-center gap-x-2">
        <AccountName v-if="method.nickname" class="max-w-full text-xl text-title" :text="method.nickname" />
        <AccountProviderLabel
          :name="provider"
          :class="method.nickname ? 'text-sm text-text' : 'text-base text-title'"
        />
        <AccountStatusTag v-if="status" :muted="!method.enabled">{{ status }}</AccountStatusTag>
      </div>
      <div v-if="!pending" class="text-sm text-hint-1">
        {{ dateLabel }} <span v-if="linkedAt" class="inline-block">{{ linkedAt }}</span>
      </div>
    </div>
    <slot :label="[provider, method.nickname, dateLabel, linkedAt].filter(Boolean).join(' ')" />
  </div>
</template>
