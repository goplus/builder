import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import * as sb2xbp from '@xgo-pkgs/sb2xbp'

import { client } from '@/apis/common'
import { accountOAuthClientForXBuilder } from '@/apis/account/oauth'
import { convertWithManifest } from '@/apis/project-conversion'
import { cloudFileHelpers } from '@/models/common/cloud/file'
import { initSignedIn } from '@/stores/user'
import { initCloudStorage } from '@/stores/cloud'
import { configureApp, setup } from '@/setup'
import { provideDisableAIGC } from '@/components/asset/preprocessing/config'
import { provideCommunityConfig } from '@/components/community/config'
import { provideProjectConfig } from '@/components/project/game/config'

import * as env from './env'

export function setupXBuilder() {
  client.setBaseUrl(env.apiBaseUrl)
  accountOAuthClientForXBuilder.setBaseUrl(env.apiBaseUrl + '/account')
  cloudFileHelpers.setConfig({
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
  configureApp(app, router, env)
  const signedIn = initSignedIn(app, { oauthClientId: env.accountOAuthClientId })
  initCloudStorage(app, signedIn)
  client.setTokenProvider(() => signedIn.ensureAccessToken())
}
