<script setup lang="ts">
import { computed } from 'vue'

import { UIFullWidthButton } from '@/components/ui'
import wechatLogo from '@/components/account/sign-in/provider-button/wechat-colorful.svg'
import qqLogo from '@/components/account/sign-in/provider-button/qq-colorful.svg'
import githubLogo from '@/components/account/sign-in/provider-button/github-colorful.svg'
import xLogo from '@/components/account/sign-in/provider-button/x-colorful.svg'

import type { ProviderName } from './PrototypeMethods.vue'
import googleLogo from './assets/google-sign-in-logo.svg'
import appleLogo from './assets/apple-sign-in-logo.svg'

const props = withDefaults(defineProps<{ provider: ProviderName; verify?: boolean }>(), { verify: false })

defineEmits<{ click: [] }>()

const providers = {
  wechat: { label: '微信', logo: wechatLogo },
  qq: { label: ' QQ ', logo: qqLogo },
  github: { label: ' GitHub ', logo: githubLogo },
  google: { label: ' Google ', logo: googleLogo },
  apple: { label: ' Apple ', logo: appleLogo },
  x: { label: ' X ', logo: xLogo }
}
const providerDetails = computed(() => providers[props.provider])
</script>

<template>
  <UIFullWidthButton
    v-radar="{
      name: 'provider-sign-in-button',
      desc: 'Start verification with this third-party provider',
      attrs: { name: provider }
    }"
    class="shrink-0 px-4!"
    @click="$emit('click')"
  >
    <span class="inline-flex items-center gap-3 align-middle text-xl/6 font-normal">
      <span class="relative inline-flex h-6 w-6 shrink-0 items-center justify-center">
        <img
          :src="providerDetails.logo"
          alt=""
          class="max-w-none shrink-0"
          :class="
            provider === 'google' ? 'absolute h-12 w-12' : provider === 'apple' ? 'absolute h-[50px] w-auto' : 'h-6 w-6'
          "
        />
      </span>
      <span v-if="provider === 'google'">使用 Google 登录</span>
      <span v-else-if="provider === 'apple'">通过 Apple 登录</span>
      <span v-else>使用{{ providerDetails.label }}{{ verify ? '验证' : '登录' }}</span>
    </span>
  </UIFullWidthButton>
</template>
