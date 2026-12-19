<script setup lang="ts">
import { computed } from 'vue'
import type { IdentityProvider } from '@/apis/account'
import { UIButton, UIIcon } from '@/components/ui'

import user from './password-section/user.svg'
import ProviderButton from './provider-button/ProviderButton.vue'
import { signInProviders } from './provider-button/provider'

const props = defineProps<{
  providers: IdentityProvider[]
  domestic: boolean
  disabled?: boolean
  secondary: boolean
}>()
defineEmits<{ provider: [provider: IdentityProvider]; password: []; more: [] }>()
const options = computed(() => signInProviders(props.providers, props.domestic))
const visible = computed(() => (props.secondary ? options.value.slice(2) : options.value.slice(0, 2)))
</script>

<template>
  <h1 class="m-0 text-center text-2xl">
    {{
      secondary
        ? $t({ zh: '其他登录方式', en: 'Other sign-in options' })
        : $t({ zh: '登录 XBuilder', en: 'Sign in to XBuilder' })
    }}
  </h1>
  <div class="flex flex-col gap-3">
    <ProviderButton
      v-for="(provider, index) in visible"
      :key="provider.name"
      :provider="provider"
      :primary="!secondary && index === 0"
      :disabled="disabled"
      @click="$emit('provider', provider)"
    />
    <button
      v-if="!secondary && options.length > 2"
      type="button"
      :disabled="disabled"
      class="link-boring flex min-h-10 cursor-pointer items-center justify-center gap-1 self-center border-none bg-transparent p-0 text-base text-text"
      @click="$emit('more')"
    >
      {{ $t({ zh: '更多登录方式', en: 'More sign-in options' }) }}<UIIcon type="arrowRightSmall" />
    </button>
    <UIButton
      v-else
      :type="options.length === 0 ? 'primary' : 'white'"
      size="large"
      class="w-full px-2"
      :disabled="disabled"
      @click="$emit('password')"
    >
      <img :src="user" alt="" class="size-5" :class="{ 'brightness-0 invert': options.length === 0 }" />
      {{ $t({ zh: '使用密码登录', en: 'Sign in with a password' }) }}
    </UIButton>
  </div>
</template>
