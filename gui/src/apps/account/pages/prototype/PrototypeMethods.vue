<script lang="ts">
export type ProviderName = 'wechat' | 'qq' | 'github' | 'google' | 'apple' | 'x'
</script>

<script setup lang="ts">
import { UIFullWidthButton } from '@/components/ui'
import userIcon from '@/components/account/sign-in/password-section/user.svg'

import PrototypeProviderButton from './PrototypeProviderButton.vue'

withDefaults(
  defineProps<{
    verify?: boolean
    expanded?: boolean
    allowPassword?: boolean
    backText?: string
  }>(),
  { verify: false, expanded: false, allowPassword: true, backText: '返回登录首页' }
)

defineEmits<{
  select: [provider: ProviderName]
  password: []
  more: []
  back: []
}>()

const primaryProviders = ['wechat', 'qq'] as const
const otherProviders = ['github', 'google', 'apple', 'x'] as const
</script>

<template>
  <div class="flex w-full flex-col items-center gap-3">
    <PrototypeProviderButton
      v-for="provider in expanded ? otherProviders : primaryProviders"
      :key="provider"
      :provider="provider"
      :verify="verify"
      @click="$emit('select', provider)"
    />
    <UIFullWidthButton
      v-if="expanded && allowPassword"
      v-radar="{ name: 'password-sign-in-button', desc: 'Open username and password authentication' }"
      :img-src="userIcon"
      class="shrink-0 px-4!"
      @click="$emit('password')"
    >
      {{ verify ? '使用密码验证' : '使用密码登录' }}
    </UIFullWidthButton>
    <a
      v-if="!expanded"
      v-radar="{ name: 'more-sign-in-methods-link', desc: 'Show additional third-party sign-in methods' }"
      href="#"
      class="mt-2 inline-flex min-h-6 items-center gap-2 text-base/6 text-grey-800 no-underline transition-colors hover:text-primary-600"
      @click.prevent="$emit('more')"
    >
      {{ verify ? '更多验证方式' : '更多登录方式' }}
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M6.33325 4L10.3333 8L6.33325 12"
          stroke="currentColor"
          stroke-width="1.07"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </a>
    <a
      v-else
      v-radar="{ name: 'back-to-sign-in-methods-link', desc: 'Return to the previous sign-in choices' }"
      href="#"
      class="mt-2 inline-flex min-h-6 items-center gap-2 text-base/6 text-grey-800 no-underline transition-colors hover:text-primary-600"
      @click.prevent="$emit('back')"
    >
      <svg
        class="rotate-180"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M6.33325 4L10.3333 8L6.33325 12"
          stroke="currentColor"
          stroke-width="1.07"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      {{ backText }}
    </a>
  </div>
</template>
