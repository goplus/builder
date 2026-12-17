import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import { VueQueryPlugin } from '@tanstack/vue-query'

import { createRadar } from '@/utils/radar'

import type { SentryConfig } from './sentry'
import { initI18n } from './i18n'
import { initSentry } from './sentry'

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
