import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'

import { client } from '@/apis/common'
import { accountOAuthClientForXBuilder } from '@/apis/account/oauth'
import { cloudHelpers } from '@/models/common/cloud'
import { initSignedIn } from '@/stores/user'
import { configureApp, setup } from '@/setup'
import { setSoundGenDemoEnabled } from '@/components/asset/gen/sound/samples'
import { provideDisableAIGC } from '@/components/asset/preprocessing/config'
import { provideCommunityConfig } from '@/components/community/config'
import { provideProjectConfig } from '@/components/project/config'

import * as env from './env'

export function setupXBuilder() {
  // Demo: simulate sound prompt enrichment and audio generation when backend sound endpoints are not deployed.
  setSoundGenDemoEnabled(env.soundGenDemoEnabled)
  client.setBaseUrl(env.apiBaseUrl)
  accountOAuthClientForXBuilder.setBaseUrl(env.apiBaseUrl + '/account')
  cloudHelpers.setConfig({
    baseUrl: env.usercontentBaseUrl,
    bucket: env.usercontentBucket
  })
  setup()
}

export function configureXBuilderApp(app: VueApp, router?: Router) {
  provideCommunityConfig(app, {
    showLicense: env.showLicense,
    showTutorialsEntry: env.showTutorialsEntry
  })
  provideDisableAIGC(app, env.disableAIGC)
  provideProjectConfig(app, { defaultFontPreferences: env.defaultFontPreferences })
  configureApp(app, router, env)
  const signedIn = initSignedIn(app, { oauthClientId: env.accountOAuthClientId })
  client.setTokenProvider(() => signedIn.ensureAccessToken())
}
