import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import * as sb2xbp from '@xgo-pkgs/sb2xbp'

import { client } from '@/apis/common'
import { accountOAuthClientForXBuilder } from '@/apis/account/oauth'
import { convertWithManifest } from '@/apis/project-conversion'
import { cloudHelpers } from '@/models/common/cloud'
import { initSignedIn } from '@/stores/user'
import { configureApp, setup } from '@/setup'
import { provideDisableAIGC } from '@/components/asset/preprocessing/config'
import { provideCommunityConfig } from '@/components/community/config'
import { provideProjectConfig } from '@/components/project/game/config'

import * as env from './env'

export function setupXBuilder() {
  client.setBaseUrl(env.apiBaseUrl)
  accountOAuthClientForXBuilder.setBaseUrl(env.apiBaseUrl + '/account')
  cloudHelpers.setConfig({
    baseUrl: env.usercontentBaseUrl,
    bucket: env.usercontentBucket
  })
  sb2xbp.setup({ convertWithManifest })
  setup()
}

export function configureXBuilderApp(app: VueApp, router?: Router) {
  provideCommunityConfig(app, {
    showLicense: env.showLicense,
    showTutorialsEntry: env.showTutorialsEntry
  })
  provideDisableAIGC(app, env.disableAIGC)
  provideProjectConfig(app, { defaultFontPreferences: env.defaultFontPreferences })
  // The full app includes admin password forms. Embedded widgets do not.
  const sentry = router == null ? env.sentry : { ...env.sentry, attachProps: false }
  configureApp(app, router, { defaultLang: env.defaultLang, sentry })
  const signedIn = initSignedIn(app, { oauthClientId: env.accountOAuthClientId })
  client.setTokenProvider(() => signedIn.ensureAccessToken())
}
