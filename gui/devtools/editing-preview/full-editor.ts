import '@/polyfills'
import { createApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { client } from '@/apis/common'
import { configureApp, setup } from '@/setup'
import { initSignedIn } from '@/stores/user'
import { provideDisableAIGC } from '@/components/asset/preprocessing/config'
import { provideCommunityConfig } from '@/components/community/config'
import { provideProjectConfig } from '@/components/project/game/config'
import FullEditorPreview from './FullEditorPreview.vue'

setup()
client.setBaseUrl(new URL('/__editing-preview-api', window.location.origin).href)
const app = createApp(FullEditorPreview)
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:pathMatch(.*)*', component: FullEditorPreview }]
})
app.use(router)
configureApp(app, router, { defaultLang: 'zh', sentry: { dsn: '', tracesSampleRate: 0, lspSampleRate: 0 } })
provideCommunityConfig(app, { showLicense: false, showTutorialsEntry: false })
provideDisableAIGC(app, true)
provideProjectConfig(app, { defaultFontPreferences: [] })
initSignedIn(app, { oauthClientId: 'editing-preview' })
app.mount('#app')
