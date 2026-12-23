<script setup lang="ts">
import { UIButton, UIDivider, UIFullWidthButton } from '@/components/ui'
import wechatMonochrome from '@/components/account/sign-in/provider-button/wechat-monochrome.svg'
import { providers, type ProviderName } from './data'

withDefaults(defineProps<{ verify?: boolean; mini?: boolean; disabledProvider?: ProviderName | null }>(), {
  verify: false,
  mini: false,
  disabledProvider: null
})
defineEmits<{ select: [provider: ProviderName]; password: [] }>()
</script>

<template>
  <div class="flex w-full flex-col items-center gap-5">
    <UIFullWidthButton
      v-for="provider in providers.slice(0, mini ? 1 : 2)"
      :key="provider.name"
      v-radar="{
        name: 'provider-button',
        label: `使用${provider.label}${verify ? '验证' : '登录'}`,
        desc: '',
        attrs: { name: provider.name }
      }"
      :primary="provider.name === 'wechat'"
      :img-src="provider.name === 'wechat' ? wechatMonochrome : provider.logo"
      :disabled="disabledProvider === provider.name"
      :class="[provider.name === 'wechat' ? 'mb-2' : null, 'px-3!']"
      @click="$emit('select', provider.name)"
    >
      <span class="text-base">使用{{ provider.label }}{{ verify ? '验证' : '登录' }}</span>
    </UIFullWidthButton>
    <div class="flex w-full items-center gap-3 text-xs text-hint-1">
      <UIDivider class="w-auto flex-1" />
      <span class="whitespace-nowrap">{{
        mini ? '在系统浏览器中验证后返回' : verify ? '其他验证方式' : '其他登录方式'
      }}</span>
      <UIDivider class="w-auto flex-1" />
    </div>
    <div class="flex flex-wrap items-center justify-center gap-4">
      <UIButton
        v-for="provider in mini ? providers.slice(1) : providers.slice(2)"
        :key="provider.name"
        v-radar="{
          name: 'provider-button',
          label: `使用 ${provider.label} ${verify ? '验证' : '登录'}`,
          desc: '',
          attrs: { name: provider.name }
        }"
        type="neutral"
        shape="circle"
        size="large"
        class="border-transparent! enabled:hover:bg-grey-400!"
        :title="`使用 ${provider.label} ${verify ? '验证' : '登录'}`"
        :disabled="disabledProvider === provider.name"
        @click="$emit('select', provider.name)"
        ><template #icon><img :src="provider.logo" :alt="provider.label" class="h-6 w-6" /></template
      ></UIButton>
    </div>
    <button
      v-radar="{ name: 'password-button', label: verify ? '使用密码验证' : '用户名密码登录', desc: '' }"
      type="button"
      class="inline-flex min-h-9 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-sm text-grey-800 hover:text-turquoise-700"
      @click="$emit('password')"
    >
      {{ verify ? '使用密码验证' : '用户名密码登录' }}
      <svg
        class="h-4 w-4"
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
    </button>
  </div>
</template>
