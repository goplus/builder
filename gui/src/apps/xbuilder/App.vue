<template>
  <UIConfigProvider :config="config">
    <UIMessageProvider>
      <SignInHandler />
      <RouterView v-if="$route.meta.isSignInCallback" />
      <MobileReminder v-else-if="showMobileReminder" />
      <UIModalProvider v-else>
        <BrowserVersionReminder />
        <UpdateNotificationWrapper>
          <CopilotRoot :route-readiness="routeReadiness">
            <TutorialRoot :route-readiness="routeReadiness">
              <ReadinessProvider :scope="routeReadiness">
                <RouterView />
              </ReadinessProvider>
              <SpotlightUI />
              <CopilotUI />
            </TutorialRoot>
          </CopilotRoot>
        </UpdateNotificationWrapper>
      </UIModalProvider>
    </UIMessageProvider>
  </UIConfigProvider>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, defineComponent, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useSignedIn } from '@/stores/user'
import { UIConfigProvider, UIModalProvider, UIMessageProvider, useMessage, type Config } from '@/components/ui'
import BrowserVersionReminder from '@/components/app/browser-check/BrowserVersionReminder.vue'
import UpdateNotificationWrapper from '@/components/app/update-check/UpdateNotificationWrapper.vue'
import CopilotRoot from '@/components/copilot/CopilotRoot.vue'
import CopilotUI from '@/components/copilot/CopilotUI.vue'
import TutorialRoot from '@/components/tutorials/TutorialRoot.vue'
import { SpotlightUI } from '@/utils/spotlight'
import { useI18n } from '@/utils/i18n'
import { createReadinessScope, ReadinessProvider } from '@/utils/readiness'
import { isMobile } from '@/utils/ua'
import { signInFailure } from '@/utils/user'
import { getUIConfig } from '@/setup'

const MobileReminder = defineAsyncComponent(() => import('@/components/app/device-check/MobileReminder.vue'))

const showMobileReminder = isMobile()

const SignInHandler = defineComponent(() => {
  const route = useRoute()
  const signedIn = useSignedIn()
  const message = useMessage()
  const { t } = useI18n()
  onUnmounted(signedIn.on('signInFailed', () => message.error(t(signInFailure))))
  watch(
    () => route.fullPath,
    () => signedIn.cancelRouteSignIn(),
    { flush: 'sync' }
  )
  return () => null
})

const i18n = useI18n()
const config = computed<Config>(() => getUIConfig(i18n))

const routeReadiness = createReadinessScope()
</script>
