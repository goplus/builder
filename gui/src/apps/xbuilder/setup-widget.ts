// Setup for widget pages that only run projects. Keep this module free of
// app-wide dependencies so the widget bundles stay small.

import type { App as VueApp } from 'vue'

import { client } from '@/apis/common'
import { accountOAuthClientForXBuilder } from '@/apis/account/oauth'
import { cloudHelpers } from '@/models/common/cloud'
import { initSignedIn } from '@/stores/user'
import { configureBaseApp } from '@/setup/base'
import { provideProjectConfig } from '@/components/project/game/config'

import * as env from './env'

export function setupXBuilderWidget() {
  client.setBaseUrl(env.apiBaseUrl)
  accountOAuthClientForXBuilder.setBaseUrl(env.apiBaseUrl + '/account')
  cloudHelpers.setConfig({
    baseUrl: env.usercontentBaseUrl,
    bucket: env.usercontentBucket
  })
}

export function configureXBuilderWidgetApp(app: VueApp) {
  provideProjectConfig(app, { defaultFontPreferences: env.defaultFontPreferences })
  configureBaseApp(app, undefined, env)
  const signedIn = initSignedIn(app, { oauthClientId: env.accountOAuthClientId })
  client.setTokenProvider(() => signedIn.ensureAccessToken())
}
