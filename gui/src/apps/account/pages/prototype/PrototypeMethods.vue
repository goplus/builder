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
    allowPassword?: boolean
    providers?: readonly ProviderName[] | null
  }>(),
  { verify: false, allowPassword: true, providers: null }
)

defineEmits<{
  select: [provider: ProviderName]
  password: []
}>()

const allProviders = ['wechat', 'qq', 'github', 'google', 'apple', 'x'] as const
</script>

<template>
  <div
    v-radar="{
      name: 'sign-in-methods-list',
      label: '登录方式',
      desc: 'Choose a sign-in method; scroll to see all options'
    }"
    role="region"
    tabindex="0"
    class="sign-in-methods-list flex min-h-0 w-full flex-1 flex-col items-center gap-3 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:thin]"
    style="scrollbar-gutter: stable"
  >
    <PrototypeProviderButton
      v-for="provider in providers ?? allProviders"
      :key="provider"
      :provider="provider"
      :verify="verify"
      @click="$emit('select', provider)"
    />
    <UIFullWidthButton
      v-if="allowPassword"
      v-radar="{ name: 'password-sign-in-button', desc: 'Open username and password authentication' }"
      :img-src="userIcon"
      class="shrink-0 px-4!"
      @click="$emit('password')"
    >
      {{ verify ? '使用账号密码验证' : '使用账号密码登录' }}
    </UIFullWidthButton>
  </div>
</template>
