<script setup lang="ts">
import { computed } from 'vue'
import type { LocaleMessage } from '@/utils/i18n'
import type { ActiveInteraction, InteractionAction } from '@/apis/account/interactions'
import { UIButton, UIFullWidthButton } from '@/components/ui'
import AccountSummary from './AccountSummary.vue'
import IdentityDetails from './IdentityDetails.vue'
import RequestedPermissions from './RequestedPermissions.vue'
import ProfileForm from './ProfileForm.vue'
import SignInForm from './SignInForm.vue'
import type { ProfileDraft } from './profile'

const props = defineProps<{
  state: ActiveInteraction
  draft: ProfileDraft | null
  busy: boolean
  retryAfter: number | null
}>()
defineEmits<{ submit: [input: InteractionAction]; reload: [] }>()

const headings: Record<ActiveInteraction['step'], LocaleMessage> = {
  signIn: { en: 'Sign in', zh: '登录' },
  addIdentity: { en: 'Add a sign-in method', zh: '添加登录方式' },
  awaitAuthentication: { en: 'Waiting for authentication', zh: '等待验证' },
  chooseAccount: { en: 'Choose an account', zh: '选择账号' },
  resolveIdentity: { en: 'Create or link an account', zh: '创建或绑定账号' },
  proveAccountControl: { en: 'Verify your account', zh: '验证账号' },
  confirmLink: { en: 'Link this sign-in method?', zh: '要绑定此登录方式吗？' },
  confirmRemoval: { en: 'Remove this sign-in method?', zh: '要移除此登录方式吗？' },
  confirmAccess: { en: 'Confirm account', zh: '确认账号' },
  reviewPermissions: { en: 'Review permissions', zh: '确认授权' }
}

const backActions = {
  verifyAgain: { en: 'Verify again', zh: '重新验证' },
  chooseResolution: { en: 'Back to account options', zh: '返回账号选项' },
  chooseProvider: { en: 'Choose another provider', zh: '选择其他平台' },
  chooseSignInMethod: { en: 'Choose another sign-in method', zh: '选择其他登录方式' }
}
const switchesAccount = computed(
  () =>
    props.state.step === 'confirmLink' &&
    props.state.currentAccount != null &&
    props.state.currentAccount.username !== props.state.targetAccount.username
)
</script>

<template>
  <h1 class="text-2xl font-semibold text-title">{{ $t(headings[state.step]) }}</h1>
  <RequestedPermissions
    v-if="
      state.type === 'authorize' &&
      ['signIn', 'confirmAccess', 'reviewPermissions', 'chooseAccount'].includes(state.step)
    "
    :app-name="state.app.displayName"
    :scope="state.scope"
  />
  <slot />
  <template v-if="'pendingIdentity' in state && state.pendingIdentity != null">
    <IdentityDetails :identity="state.pendingIdentity" />
  </template>
  <AccountSummary
    v-if="
      state.currentAccount != null &&
      (state.step !== 'proveAccountControl' || state.targetAccount == null) &&
      (state.step !== 'confirmLink' || switchesAccount)
    "
    :account="state.currentAccount"
    :label="$t({ en: 'Current account', zh: '当前账号' })"
  />
  <UIFullWidthButton
    v-if="state.actions.includes('useCurrentAccount')"
    primary
    class="px-2!"
    :disabled="busy"
    @click="$emit('submit', { action: 'useCurrentAccount' })"
  >
    {{ $t({ en: 'Use current account', zh: '使用当前账号' }) }}
  </UIFullWidthButton>
  <UIFullWidthButton
    v-if="state.actions.includes('continueToApp')"
    primary
    class="px-2!"
    :disabled="busy"
    @click="$emit('submit', { action: 'continueToApp' })"
  >
    {{ $t({ en: 'Continue to app', zh: '继续前往应用' }) }}
  </UIFullWidthButton>
  <SignInForm
    v-if="state.step === 'signIn' || state.step === 'addIdentity' || state.step === 'proveAccountControl'"
    :key="state.step"
    :state="state"
    :busy="busy"
    :retry-after="retryAfter"
    @submit="$emit('submit', $event)"
  />
  <template v-else-if="state.step === 'awaitAuthentication'">
    <p class="text-grey-900">
      {{
        Date.parse(state.attemptExpiresAt) <= Date.now()
          ? $t({
              en: `Authentication with ${state.provider.displayName} timed out.`,
              zh: `${state.provider.displayName} 验证超时。`
            })
          : state.provider.displayName
      }}
    </p>
    <UIFullWidthButton
      v-if="state.actions.includes('continueAuthentication')"
      primary
      class="px-2!"
      :disabled="busy"
      @click="$emit('submit', { action: 'continueAuthentication' })"
    >
      {{ $t({ en: 'Continue', zh: '继续' }) }}
    </UIFullWidthButton>
    <UIButton
      v-if="state.actions.includes('retryAuthentication')"
      size="large"
      :disabled="busy"
      @click="$emit('submit', { action: 'retryAuthentication' })"
    >
      {{ $t({ en: 'Try again', zh: '重试' }) }}
    </UIButton>
    <button
      type="button"
      class="link-boring cursor-pointer border-none bg-transparent"
      :disabled="busy"
      @click="$emit('reload')"
    >
      {{ $t({ en: 'Check status', zh: '刷新状态' }) }}
    </button>
  </template>
  <template v-else-if="state.step === 'chooseAccount'">
    <AccountSummary
      :account="state.verifiedAccount"
      :label="
        $t({
          en: `Linked to ${state.pendingIdentity.provider.displayName}`,
          zh: `已绑定 ${state.pendingIdentity.provider.displayName} 的账号`
        })
      "
    />
    <UIFullWidthButton
      v-if="state.actions.includes('switchAccount')"
      class="px-2!"
      :disabled="busy"
      @click="$emit('submit', { action: 'switchAccount' })"
    >
      {{ $t({ en: 'Switch to this account', zh: '切换到此账号' }) }}
    </UIFullWidthButton>
  </template>
  <ProfileForm
    v-else-if="state.step === 'resolveIdentity' && draft != null"
    :state="state"
    :draft="draft"
    :busy="busy"
    @reload="$emit('reload')"
    @submit="$emit('submit', $event)"
  />
  <template v-else-if="state.step === 'confirmLink'">
    <AccountSummary
      :account="state.targetAccount"
      :label="
        state.currentAccount != null && !switchesAccount
          ? $t({ en: 'Current account', zh: '当前账号' })
          : $t({ en: 'Account to link', zh: '要绑定的账号' })
      "
    />
    <p v-if="switchesAccount" class="text-grey-900">
      {{
        $t({
          en: `You will switch to @${state.targetAccount.username}.`,
          zh: `绑定后将切换到 @${state.targetAccount.username}。`
        })
      }}
    </p>
    <UIFullWidthButton
      v-if="state.actions.includes('confirmLink')"
      primary
      class="px-2!"
      :disabled="busy"
      @click="$emit('submit', { action: 'confirmLink' })"
    >
      {{
        state.type === 'addIdentity'
          ? $t({ en: 'Link sign-in method', zh: '绑定登录方式' })
          : $t({ en: 'Link and sign in', zh: '绑定并登录' })
      }}
    </UIFullWidthButton>
  </template>
  <template v-else-if="state.step === 'confirmRemoval'">
    <div class="rounded-md bg-red-100 p-3">
      <IdentityDetails :identity="state.selectedIdentity" />
    </div>
    <h2 class="text-lg font-semibold text-title">
      {{ $t({ en: 'Sign-in methods to keep', zh: '将保留的登录方式' }) }}
    </h2>
    <IdentityDetails v-for="(item, index) in state.remainingIdentities" :key="index" :identity="item" />
    <UIButton
      v-if="state.actions.includes('confirmRemoval')"
      type="red"
      size="large"
      :disabled="busy"
      @click="$emit('submit', { action: 'confirmRemoval' })"
    >
      {{ $t({ en: 'Remove sign-in method', zh: '移除登录方式' }) }}
    </UIButton>
  </template>
  <UIFullWidthButton
    v-else-if="state.actions.includes('approve')"
    primary
    class="px-2!"
    :disabled="busy"
    @click="$emit('submit', { action: 'approve' })"
  >
    {{ $t({ en: 'Allow access', zh: '允许访问' }) }}
  </UIFullWidthButton>
  <template v-for="(label, action) in backActions" :key="action">
    <button
      v-if="state.actions.includes(action)"
      type="button"
      class="link-boring cursor-pointer border-none bg-transparent"
      :disabled="busy"
      @click="$emit('submit', { action })"
    >
      {{ $t(label) }}
    </button>
  </template>
  <UIButton
    v-if="state.actions.includes('cancel')"
    size="large"
    type="white"
    :disabled="busy"
    @click="$emit('submit', { action: 'cancel' })"
  >
    {{
      state.step === 'reviewPermissions' ? $t({ en: 'Deny access', zh: '拒绝访问' }) : $t({ en: 'Cancel', zh: '取消' })
    }}
  </UIButton>
</template>
