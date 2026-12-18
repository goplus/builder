<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { getCleanupSignal } from '@/utils/disposable'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { usePageTitle } from '@/utils/utils'
import { useSignedIn } from '@/stores/user'
import { UIError, useMessage } from '@/components/ui'

const props = defineProps<{ takeSearch: () => string }>()
const signedIn = useSignedIn()
const router = useRouter()
const message = useMessage()
const { t } = useI18n()
const signal = getCleanupSignal(onBeforeUnmount)
const invalid = ref(false)
const signingIn = { en: 'Signing in...', zh: '登录中...' }
const signInFailed = { en: 'Sign-in failed', zh: '登录失败' }
usePageTitle(() => (invalid.value ? signInFailed : signingIn))

const { fn: restart } = useMessageHandle(() => signedIn.signIn({ signal }), signInFailed)

onMounted(async () => {
  try {
    const { status, destination } = await signedIn.completeSignIn(props.takeSearch(), signal)
    if (signal.aborted) return
    const failure = await router.replace(destination)
    if (failure != null) invalid.value = true
    else if (status === 'failed')
      message.error(t({ en: 'Sign-in failed. Please try again.', zh: '登录失败，请重试。' }))
  } catch {
    if (!signal.aborted) invalid.value = true
  }
})
</script>

<template>
  <UIError v-if="invalid" :retry="restart">
    {{ $t(signInFailed) }}
    <template #sub-message>
      <RouterLink v-radar="{ name: 'return-home', desc: 'Return to the XBuilder home page' }" to="/" replace>
        {{ $t({ en: 'Return to home page', zh: '回到首页' }) }}
      </RouterLink>
    </template>
  </UIError>
  <div v-else class="h-screen flex items-center justify-center">
    <h4>{{ $t(signingIn) }}</h4>
  </div>
</template>
