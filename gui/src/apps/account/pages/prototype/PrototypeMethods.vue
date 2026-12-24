<script setup lang="ts">
import PrototypeButton from './PrototypeButton.vue'
import PrototypeTextButton from './PrototypeTextButton.vue'
import { UIButton, UIDivider } from '@/components/ui'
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
    <div class="mb-2 flex w-full flex-col gap-3">
      <PrototypeButton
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
        @click="$emit('select', provider.name)"
      >
        使用{{ provider.label }}{{ verify ? '验证' : '登录' }}
      </PrototypeButton>
    </div>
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
    <PrototypeTextButton
      v-radar="{ name: 'password-button', label: verify ? '使用密码验证' : '用户名密码登录', desc: '' }"
      arrow
      @click="$emit('password')"
    >
      {{ verify ? '使用密码验证' : '用户名密码登录' }}
    </PrototypeTextButton>
  </div>
</template>
