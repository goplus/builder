<template>
  <UIConfigProvider :config="config">
    <UIMessageProvider>
      <MobileReminder v-if="showMobileReminder" />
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
import { computed, defineAsyncComponent } from 'vue'
import { UIConfigProvider, UIModalProvider, UIMessageProvider, type Config } from '@/components/ui'
import BrowserVersionReminder from '@/components/app/browser-check/BrowserVersionReminder.vue'
import UpdateNotificationWrapper from '@/components/app/update-check/UpdateNotificationWrapper.vue'
import CopilotRoot from '@/components/copilot/CopilotRoot.vue'
import CopilotUI from '@/components/copilot/CopilotUI.vue'
import { useProvideLocalSpxRuntimeSelection } from '@/components/project/game/runner/local-runtime-selection'
import TutorialRoot from '@/components/tutorials/TutorialRoot.vue'
import { SpotlightUI } from '@/utils/spotlight'
import { useI18n } from '@/utils/i18n'
import { createReadinessScope, ReadinessProvider } from '@/utils/readiness'
import { isMobile } from '@/utils/ua'
import { getUIConfig } from '@/setup'

const MobileReminder = defineAsyncComponent(() => import('@/components/app/device-check/MobileReminder.vue'))

const showMobileReminder = isMobile()

const i18n = useI18n()
const config = computed<Config>(() => getUIConfig(i18n))

const routeReadiness = createReadinessScope()

useProvideLocalSpxRuntimeSelection()
</script>
