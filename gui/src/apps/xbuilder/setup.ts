import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import * as sb2xbp from '@xgo-pkgs/sb2xbp'

import { convertWithManifest } from '@/apis/project-conversion'
import { configureFullApp } from '@/setup'
import { provideDisableAIGC } from '@/components/asset/preprocessing/config'
import { provideCommunityConfig } from '@/components/community/config'

import * as env from './env'
import { configureXBuilderBaseApp, setupXBuilderBase } from './setup-base'

export function setupXBuilder() {
  setupXBuilderBase()
  sb2xbp.setup({ convertWithManifest })
}

export function configureXBuilderApp(app: VueApp, router?: Router) {
  provideCommunityConfig(app, {
    showLicense: env.showLicense,
    showTutorialsEntry: env.showTutorialsEntry
  })
  provideDisableAIGC(app, env.disableAIGC)
  configureXBuilderBaseApp(app, router)
  configureFullApp(app)
}
