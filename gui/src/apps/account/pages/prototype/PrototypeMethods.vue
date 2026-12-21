<script lang="ts">
export type ProviderName = 'wechat' | 'qq' | 'github' | 'google' | 'apple' | 'x'
</script>

<script setup lang="ts">
import { UIButton, UIDivider, UIFullWidthButton } from '@/components/ui'
import wechatLogo from '@/components/account/sign-in/provider-button/wechat-monochrome.svg'
import qqLogo from '@/components/account/sign-in/provider-button/qq-colorful.svg'
import githubLogo from '@/components/account/sign-in/provider-button/github-colorful.svg'
import googleLogo from '@/components/account/sign-in/provider-button/google-colorful.svg'
import appleLogo from '@/components/account/sign-in/provider-button/apple-colorful.svg'
import xLogo from '@/components/account/sign-in/provider-button/x-colorful.svg'

withDefaults(defineProps<{ verify?: boolean }>(), { verify: false })

defineEmits<{
  select: [provider: ProviderName]
  password: []
}>()

const primaryProviders = [
  { name: 'wechat' as const, label: '微信', logo: wechatLogo },
  { name: 'qq' as const, label: 'QQ', logo: qqLogo }
]
const otherProviders = [
  { name: 'github' as const, label: 'GitHub', logo: githubLogo },
  { name: 'google' as const, label: 'Google', logo: googleLogo },
  { name: 'apple' as const, label: 'Apple', logo: appleLogo },
  { name: 'x' as const, label: 'X', logo: xLogo }
]
</script>

<template>
  <div class="flex flex-col items-center gap-5">
    <UIFullWidthButton
      v-for="(provider, index) in primaryProviders"
      :key="provider.name"
      :primary="index === 0"
      :img-src="provider.logo"
      @click="$emit('select', provider.name)"
    >
      使用{{ provider.name === 'qq' ? ' QQ ' : '微信' }}{{ verify ? '验证' : '登录' }}
    </UIFullWidthButton>

    <div class="flex w-full items-center gap-3 text-sm text-hint-1">
      <UIDivider class="w-auto flex-1" />
      <span class="whitespace-nowrap">{{ verify ? '其他验证方式' : '其他登录方式' }}</span>
      <UIDivider class="w-auto flex-1" />
    </div>

    <div class="flex items-center gap-4">
      <UIButton
        v-for="provider in otherProviders"
        :key="provider.name"
        type="neutral"
        shape="circle"
        size="large"
        class="border-transparent! enabled:hover:bg-grey-400! enabled:active:bg-grey-500!"
        :title="'使用 ' + provider.label + (verify ? ' 验证' : ' 登录')"
        @click="$emit('select', provider.name)"
      >
        <template #icon><img :src="provider.logo" :alt="provider.label" class="h-6 w-6" /></template>
      </UIButton>
    </div>

    <a
      href="#"
      class="inline-flex items-center gap-1 text-[14px]/5 text-grey-800 no-underline transition-colors duration-200 hover:text-[#0aa5be]"
      @click.prevent="$emit('password')"
    >
      {{ verify ? '用户名密码验证' : '用户名密码登录' }}
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M6.33325 4L10.3333 8L6.33325 12"
          stroke="currentColor"
          stroke-width="1.07"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </a>
  </div>
</template>
