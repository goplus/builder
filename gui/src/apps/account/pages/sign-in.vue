<template>
  <AccountLayout v-if="request == null" step="error">
    <UIError class="min-h-50">
      {{ $t({ en: 'Unable to start sign-in', zh: '无法登录' }) }}
      <template #sub-message>
        {{
          $t({
            en: 'Return to the app and sign in again.',
            zh: '请回到应用重新登录。'
          })
        }}
      </template>
    </UIError>
  </AccountLayout>
  <SignIn v-else :key="JSON.stringify(request)" :request="request" />
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'

import { normalizeLang, useI18n } from '@/utils/i18n'
import { usePageTitle } from '@/utils/utils'
import type { OAuthRequest } from '@/apis/account'
import AccountLayout from '@/components/account/sign-in/AccountLayout.vue'
import SignIn from '@/components/account/sign-in/SignInForm.vue'
import { UIError } from '@/components/ui'

const route = useRoute()
const i18n = useI18n()

watch(
  () => route.query.uiLocales,
  (uiLocales) => {
    if (typeof uiLocales === 'string' && uiLocales.trim() !== '') {
      i18n.setLang(normalizeLang(uiLocales))
    }
  },
  { immediate: true }
)

const request = computed<OAuthRequest | null>(() => {
  const clientId = typeof route.query.clientID === 'string' ? route.query.clientID : ''
  const requestUri = typeof route.query.requestURI === 'string' ? route.query.requestURI.trim() : ''
  if (clientId === '' || requestUri === '') return null
  return { clientId, requestUri }
})

usePageTitle({ en: 'Sign in', zh: '登录' })
</script>
