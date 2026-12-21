// Setup shared by the XBuilder app and lightweight pages such as widget frames.
// Keep this module free of dependencies on the full app, so those pages stay small.

import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'

import { client } from '@/apis/common'
import { accountOAuthClientForXBuilder } from '@/apis/account/oauth'
import { cloudHelpers } from '@/models/common/cloud'
import { initSignedIn } from '@/stores/user'
import { configureBaseApp, setup } from '@/setup/base'
import { provideProjectConfig } from '@/components/project/game/config'

import * as env from './env'

export function setupXBuilderBase() {
  client.setBaseUrl(env.apiBaseUrl)
  accountOAuthClientForXBuilder.setBaseUrl(env.apiBaseUrl + '/account')
  cloudHelpers.setConfig({
    baseUrl: env.usercontentBaseUrl,
    bucket: env.usercontentBucket
  })
  setup()
}

export function configureXBuilderBaseApp(app: VueApp, router?: Router) {
  provideProjectConfig(app, { defaultFontPreferences: env.defaultFontPreferences })
  configureBaseApp(app, router, env)
  const signedIn = initSignedIn(app, { oauthClientId: env.accountOAuthClientId })
  client.setTokenProvider(() => signedIn.ensureAccessToken())
}
