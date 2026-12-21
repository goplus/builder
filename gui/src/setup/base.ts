import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { setWasmUrl as setDotLottieWasmUrl } from '@lottiefiles/dotlottie-vue'

import { initDeveloperMode } from '@/utils/developer-mode'
import { createRadar } from '@/utils/radar'

import type { SentryConfig } from './sentry'
import { initDayjs } from './dayjs'
import { initI18n } from './i18n'
import { initSentry } from './sentry'

function initDotLottie() {
  const dotLottiePlayerWasmUrl = new URL('@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm', import.meta.url).href
  setDotLottieWasmUrl(dotLottiePlayerWasmUrl)
}

/** Do general app setup, including shared library init and app-level global state/bootstrap side effects. */
export function setup() {
  initDotLottie()
  initDayjs()
  initDeveloperMode()
}

export type AppConfig = {
  defaultLang: string
  sentry: SentryConfig
}

/** Configure the Vue app with plugins needed by every app, including widgets. */
export function configureBaseApp(app: VueApp, router: Router | undefined, config: AppConfig) {
  initSentry(app, router, config.sentry)
  initI18n(app, config.defaultLang)
  app.use(VueQueryPlugin, {
    queryClientConfig: {
      defaultOptions: {
        queries: {
          refetchOnReconnect: false,
          refetchOnWindowFocus: false
        }
      }
    }
  })
  app.use(createRadar())
}
