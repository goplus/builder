<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ActiveInteraction, InteractionAction } from '@/apis/account/interactions'
import { UIFullWidthButton } from '@/components/ui'
import PasswordSection from '@/components/account/sign-in/password-section/PasswordSection.vue'
import ProviderButton from '@/components/account/sign-in/provider-button/ProviderButton.vue'
import AccountSummary from './AccountSummary.vue'

const props = defineProps<{
  state: Extract<ActiveInteraction, { step: 'signIn' | 'addIdentity' | 'proveAccountControl' }>
  busy: boolean
  retryAfter: number | null
}>()
defineEmits<{ submit: [input: InteractionAction] }>()

const choosing = ref(props.state.resultCode != null)
const showPassword = ref(false)
const providers = computed(() =>
  props.state.actions.includes('authenticate') ? props.state.providers.filter((p) => p.enabled) : []
)
const target = computed(() => (props.state.step === 'proveAccountControl' ? props.state.targetAccount : null))
const passwordAction = computed(() => {
  if (props.state.actions.includes('signInWithPassword')) return 'signInWithPassword'
  if (props.state.actions.includes('proveWithPassword')) return 'proveWithPassword'
  return null
})
</script>

<template>
  <template v-if="state.step === 'proveAccountControl'">
    <AccountSummary
      v-if="target != null"
      :account="target"
      :label="$t({ en: 'Account to verify', zh: '待验证的账号' })"
    />
    <p class="m-0 text-grey-900">
      {{
        target == null
          ? $t({
              en: 'Use a sign-in method already linked to your existing account.',
              zh: '请使用已有账号绑定的登录方式进行验证。'
            })
          : $t({
              en: 'Verify this account with an existing sign-in method.',
              zh: '请使用此账号已有的登录方式进行验证。'
            })
      }}
    </p>
  </template>

  <button
    v-if="
      state.step === 'signIn' &&
      state.currentAccount != null &&
      !choosing &&
      (providers.length > 0 || passwordAction != null)
    "
    type="button"
    class="link-boring cursor-pointer border-none bg-transparent"
    :disabled="busy"
    @click="choosing = true"
  >
    {{ $t({ en: 'Use another account', zh: '使用其他账号' }) }}
  </button>
  <template v-else>
    <template v-if="showPassword || providers.length === 0">
      <PasswordSection
        v-if="passwordAction != null"
        :action="passwordAction"
        :fixed-target="target != null"
        :busy="busy"
        :retry-after="retryAfter"
        @submit="$emit('submit', $event)"
      />
      <p v-else class="m-0 text-grey-900">
        {{ $t({ en: 'No sign-in methods are available in this browser.', zh: '当前浏览器没有可用的登录方式。' }) }}
      </p>
      <button
        v-if="providers.length > 0"
        type="button"
        class="link-boring cursor-pointer border-none bg-transparent"
        :disabled="busy"
        @click="showPassword = false"
      >
        {{ $t({ en: 'Other sign-in methods', zh: '其他登录方式' }) }}
      </button>
    </template>
    <template v-else>
      <template v-for="(provider, index) in providers" :key="provider.name">
        <ProviderButton
          v-if="state.step === 'signIn'"
          :provider="provider"
          class="px-2!"
          :primary="index === 0 && state.currentAccount == null"
          :disabled="busy"
          @click="$emit('submit', { action: 'authenticate', provider: provider.name })"
        />
        <UIFullWidthButton
          v-else
          :disabled="busy"
          class="px-2!"
          @click="$emit('submit', { action: 'authenticate', provider: provider.name })"
        >
          {{
            state.step === 'addIdentity'
              ? provider.displayName
              : $t({ en: `Verify with ${provider.displayName}`, zh: `使用 ${provider.displayName} 验证` })
          }}
        </UIFullWidthButton>
      </template>
      <button
        v-if="passwordAction != null"
        type="button"
        class="link-boring cursor-pointer border-none bg-transparent"
        :disabled="busy"
        @click="showPassword = true"
      >
        {{
          passwordAction === 'proveWithPassword'
            ? $t({ en: 'Verify with a password', zh: '使用密码验证' })
            : $t({ en: 'Sign in with a password', zh: '使用密码登录' })
        }}
      </button>
    </template>
  </template>
</template>
