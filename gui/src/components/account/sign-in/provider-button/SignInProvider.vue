<script setup lang="ts">
import { computed } from 'vue'
import AccountButton from '@/components/account/AccountButton.vue'
import type { IdentityProvider } from '@/apis/account'
import { spacingLocaleZhMessage } from '@/utils/utils'
import { providerIcons } from './provider'

const props = defineProps<{
  provider: IdentityProvider
  primary?: boolean
  disabled?: boolean
}>()
defineEmits<{ click: [] }>()

const logo = computed(() => {
  const icons = providerIcons[props.provider.name.toLowerCase()]
  return props.primary ? icons?.white : icons?.color
})

const signInMessage = computed(() => {
  const { name, displayName } = props.provider
  if (name === 'wechat') return { en: 'Sign in with WeChat', zh: '使用微信登录' }
  return spacingLocaleZhMessage({
    en: `Sign in with ${displayName}`,
    zh: `使用${displayName}登录`
  })
})
</script>

<template>
  <AccountButton sign-in :primary="primary" :disabled="disabled" @click="$emit('click')">
    <img
      v-if="logo"
      :src="logo"
      class="size-6 shrink-0"
      :class="{ invert: primary && provider.name === 'apple' }"
      alt=""
    />
    <span class="min-w-0">{{ $t(signInMessage) }}</span>
    <slot />
  </AccountButton>
</template>
