<script setup lang="ts">
import AccountStatusTag from '../AccountStatusTag.vue'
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
  expanded?: boolean
  hidePassword?: boolean
  neutral?: boolean
  icons?: Record<string, string>
  lastMethod?: string
}>()
defineEmits<{ provider: [provider: IdentityProvider]; password: []; more: []; back: [] }>()
const options = computed(() => signInProviders(props.providers, props.domestic))
</script>

<template>
  <h1 v-if="secondary" class="m-0 text-center text-2xl">
    {{ $t({ zh: '其他登录方式', en: 'Other sign-in options' }) }}
  </h1>
  <MethodOptions
    :providers="options"
    :expanded="expanded"
    :secondary="secondary"
    :disabled="disabled"
    @more="$emit('more')"
    @back="$emit('back')"
  >
    <template #default="{ provider, index }">
      <SignInProvider
        :provider="provider"
        :primary="!neutral && !secondary && index === 0"
        :color-icon="icons?.[provider.displayName]"
        :disabled="disabled"
        @click="$emit('provider', provider)"
      >
        <AccountStatusTag v-if="provider.name === lastMethod">{{
          $t({ zh: '上次使用', en: 'Last used' })
        }}</AccountStatusTag>
      </SignInProvider>
    </template>
    <template v-if="!hidePassword" #password>
      <AccountButton :primary="options.length === 0" :disabled="disabled" @click="$emit('password')">
        <span
          :class="options.length === 0 ? 'text-grey-100' : 'text-text'"
          aria-hidden="true"
          class="size-6 shrink-0 bg-current mask-contain mask-center mask-no-repeat"
          :style="{ maskImage: `url(&quot;${user}&quot;)` }"
        />
        <span>{{ $t({ zh: '使用密码登录', en: 'Sign in with a password' }) }}</span>
        <AccountStatusTag v-if="lastMethod === 'password'">{{
          $t({ zh: '上次使用', en: 'Last used' })
        }}</AccountStatusTag>
      </AccountButton>
    </template>
  </MethodOptions>
</template>
