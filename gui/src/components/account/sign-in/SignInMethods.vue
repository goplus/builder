<script setup lang="ts">
import { computed } from 'vue'
import AccountButton from '@/components/account/AccountButton.vue'
import type { IdentityProvider } from '@/apis/account'

import MethodOptions from './MethodOptions.vue'
import user from './password-section/user.svg'
import SignInProvider from './provider-button/SignInProvider.vue'
import { signInProviders } from './provider-button/provider'

const props = defineProps<{
  providers: IdentityProvider[]
  domestic: boolean
  disabled?: boolean
  secondary: boolean
  browserHint?: string
  lastMethod?: string
}>()
defineEmits<{ provider: [provider: IdentityProvider]; password: []; more: []; back: [] }>()
const options = computed(() => signInProviders(props.providers, props.domestic))
</script>

<template>
  <h1 v-if="secondary" class="m-0 -mb-0.5 text-center text-2xl tablet:-mb-1.5">
    {{ $t({ zh: '其他登录方式', en: 'Other sign-in options' }) }}
  </h1>
  <MethodOptions
    :providers="options"
    :secondary="secondary"
    :disabled="disabled"
    @more="$emit('more')"
    @back="$emit('back')"
  >
    <template #default="{ provider, index }">
      <SignInProvider
        :provider="provider"
        :primary="!secondary && index === 0"
        :disabled="disabled"
        @click="$emit('provider', provider)"
      >
        <span
          v-if="provider.name === lastMethod"
          class="shrink-0 rounded-sm bg-primary-100 px-1.5 text-sm text-primary-700"
          >{{ $t({ zh: '上次使用', en: 'Last used' }) }}</span
        >
      </SignInProvider>
      <p v-if="browserHint && provider.name !== 'wechat'" class="mt-1.5 text-center text-sm text-balance text-grey-900">
        {{ browserHint }}
      </p>
    </template>
    <template #password>
      <AccountButton sign-in :primary="options.length === 0" :disabled="disabled" @click="$emit('password')">
        <img :src="user" alt="" class="size-6 shrink-0" :class="{ 'brightness-0 invert': options.length === 0 }" />
        <span>{{ $t({ zh: '使用密码登录', en: 'Sign in with a password' }) }}</span>
        <span
          v-if="lastMethod === 'password'"
          class="shrink-0 rounded-sm bg-primary-100 px-1.5 text-sm text-primary-700"
          >{{ $t({ zh: '上次使用', en: 'Last used' }) }}</span
        >
      </AccountButton>
    </template>
  </MethodOptions>
</template>
