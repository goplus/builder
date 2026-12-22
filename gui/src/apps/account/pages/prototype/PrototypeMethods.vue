<script setup lang="ts">
import { UIButton, UIDivider, UIFullWidthButton, UIIcon } from '@/components/ui'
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
      class="px-3!"
      @click="$emit('select', provider.name)"
    >
      <span class="text-base">使用{{ provider.label }}{{ verify ? '验证' : '登录' }}</span>
    </UIFullWidthButton>
    <p v-if="mini" class="-mt-3 mb-0 text-center text-xs text-hint-1">使用当前微信，在小程序内完成验证</p>
    <div class="flex w-full items-center gap-3 text-xs text-hint-1">
      <UIDivider class="w-auto flex-1" />
      <span class="whitespace-nowrap">{{
        mini ? '在系统浏览器中验证后返回' : verify ? '其他验证方式' : '其他登录方式'
      }}</span>
      <UIDivider class="w-auto flex-1" />
    </div>
    <div v-if="mini" class="grid w-full grid-cols-2 gap-3">
      <button
        v-for="provider in providers.slice(1)"
        :key="provider.name"
        v-radar="{
          name: 'provider-button',
          label: `使用 ${provider.label} ${verify ? '验证' : '登录'}`,
          desc: '在系统浏览器中验证后返回',
          attrs: { name: provider.name }
        }"
        type="button"
        class="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-grey-500 bg-white px-2 text-sm text-title transition-colors hover:border-turquoise-400 hover:bg-turquoise-100 disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="disabledProvider === provider.name"
        @click="$emit('select', provider.name)"
      >
        <img :src="provider.logo" alt="" class="h-5 w-5" />{{ provider.label }}
      </button>
    </div>
    <div v-else class="flex items-center gap-4">
      <UIButton
        v-for="provider in providers.slice(2)"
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
        ><template #icon><img :src="provider.logo" alt="" class="h-6 w-6" /></template
      ></UIButton>
    </div>
    <button
      v-radar="{ name: 'password-button', label: verify ? '使用密码验证' : '用户名密码登录', desc: '' }"
      type="button"
      class="inline-flex min-h-9 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-sm text-grey-800 hover:text-turquoise-700"
      @click="$emit('password')"
    >
      {{ verify ? '使用密码验证' : '用户名密码登录' }}<UIIcon type="arrowRightSmall" class="h-4 w-4" />
    </button>
  </div>
</template>
