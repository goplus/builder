<script lang="ts">
function getPendingAuthorizationKey(request: OAuthRequest) {
  return `builder-account-pending-authorization:${request.clientId}:${request.requestUri}`
}

function hasPendingAuthorization(request: OAuthRequest) {
  return sessionStorage.getItem(getPendingAuthorizationKey(request)) === '1'
}

function markPendingAuthorization(request: OAuthRequest) {
  sessionStorage.setItem(getPendingAuthorizationKey(request), '1')
}

function clearPendingAuthorization(request: OAuthRequest) {
  sessionStorage.removeItem(getPendingAuthorizationKey(request))
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import {
  buildIdentityProviderAuthorizeUrl,
  createSessionWithPassword,
  revokeSession,
  getIdentityProviders,
  getPasswordSignInRetryAfter,
  getSession
} from '@/apis/account'
import type { IdentityProvider, OAuthRequest, PasswordSignInPayload } from '@/apis/account'
import { accountOAuthApis } from '@/apis/account/oauth'
import { UIError, UILoading } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'
import { composeQuery, useQuery } from '@/utils/query'

import CurrentAccount from './CurrentAccount.vue'
import AccountLayout from './AccountLayout.vue'
import PasswordSection from './password-section/PasswordSection.vue'
import SignInMethods from './SignInMethods.vue'

const props = defineProps<{
  request: OAuthRequest
}>()

const showPasswordForm = ref(false)
const secondary = ref(false)
const domestic = import.meta.env.MODE === 'production-cn'

const isRedirectingToApp = ref(false)

function completeSignInWithCurrentAccount() {
  clearPendingAuthorization(props.request)
  const authorizeUrl = accountOAuthApis.buildAuthorizeUrl({
    client_id: props.request.clientId,
    request_uri: props.request.requestUri
  })
  isRedirectingToApp.value = true
  window.location.assign(authorizeUrl)
}

const sessionQuery = useQuery({
  queryFn: getSession,
  failureSummaryMessage: { en: 'Failed to get current session', zh: '获取当前会话失败' }
})
const idpsQuery = useQuery({
  queryFn: () => getIdentityProviders(props.request),
  failureSummaryMessage: {
    en: 'Couldn’t load sign-in methods',
    zh: '无法加载登录方式'
  }
})
const {
  isLoading: isInitializing,
  error: initializationError,
  refetch: reinitialize
} = useQuery({
  queryFn: (ctx) => Promise.all([composeQuery(ctx, sessionQuery), composeQuery(ctx, idpsQuery)]),
  failureSummaryMessage: {
    en: 'Couldn’t load sign-in',
    zh: '无法加载登录页'
  }
})

watch(sessionQuery.data, (session) => {
  if (session != null && hasPendingAuthorization(props.request)) {
    completeSignInWithCurrentAccount()
  }
})

const { fn: handleSwitchAccount, isLoading: isSwitchingAccount } = useMessageHandle(
  async () => {
    await revokeSession()
    secondary.value = false
    showPasswordForm.value = false
    sessionQuery.refetch()
  },
  { en: 'Failed to switch account', zh: '切换账号失败' }
)

const isRedirectingToProvider = ref(false)
const passwordSignInRetryAfter = ref<number | null>(null)

function handleSignInWithProvider(provider: IdentityProvider) {
  markPendingAuthorization(props.request)
  isRedirectingToProvider.value = true
  window.location.assign(buildIdentityProviderAuthorizeUrl(provider.name, props.request))
}

const { fn: handleSignInWithPasswordSubmit, isLoading: isSubmittingSignInWithPassword } = useMessageHandle(
  async (payload: PasswordSignInPayload) => {
    try {
      await createSessionWithPassword(payload)
    } catch (error) {
      const retryAfter = getPasswordSignInRetryAfter(error)
      if (retryAfter == null) throw error
      passwordSignInRetryAfter.value = retryAfter
      return
    }
    completeSignInWithCurrentAccount()
  },
  { en: 'Failed to sign in', zh: '登录失败' }
)

const step = computed(() => {
  if (isRedirectingToProvider.value || isRedirectingToApp.value) return 'redirect'
  if (isInitializing.value) return 'loading'
  if (initializationError.value != null) return 'error'
  if (sessionQuery.data.value != null) return 'current'
  if (showPasswordForm.value) return 'password'
  return secondary.value ? 'other' : 'login'
})

function goBack() {
  if (showPasswordForm.value) showPasswordForm.value = false
  else secondary.value = false
}
</script>

<template>
  <AccountLayout
    :step="step"
    :back="step === 'password'"
    :back-disabled="isSubmittingSignInWithPassword"
    @back="goBack"
  >
    <div
      v-if="step === 'loading' || step === 'redirect'"
      class="flex min-h-45 flex-col items-center justify-center gap-6"
      role="status"
    >
      <UILoading />
      <p v-if="step === 'redirect'" class="m-0 text-text">{{ $t({ en: 'Redirecting…', zh: '正在跳转…' }) }}</p>
    </div>
    <UIError v-else-if="initializationError != null" class="min-h-50" :retry="reinitialize">
      {{ $t(initializationError.userMessage) }}
    </UIError>
    <CurrentAccount
      v-else-if="sessionQuery.data.value != null"
      :user="sessionQuery.data.value.user"
      :switching="isSwitchingAccount"
      sign-out-on-switch
      @continue="completeSignInWithCurrentAccount"
      @switch-account="handleSwitchAccount"
    />
    <PasswordSection
      v-else-if="showPasswordForm"
      :is-submitting="isSubmittingSignInWithPassword"
      :retry-after="passwordSignInRetryAfter"
      @submit="handleSignInWithPasswordSubmit"
    />
    <SignInMethods
      v-else
      :secondary="secondary"
      :providers="idpsQuery.data.value ?? []"
      :domestic="domestic"
      :disabled="isSwitchingAccount"
      @more="secondary = true"
      @back="goBack"
      @provider="handleSignInWithProvider"
      @password="showPasswordForm = true"
    />
  </AccountLayout>
</template>
