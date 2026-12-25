import '@/polyfills'
import '@/app.css'

import { createApp, h, watchEffect } from 'vue'
import { UIConfigProvider } from '@/components/ui'
import { getUIConfig } from '@/setup/i18n'
import { createI18n } from '@/utils/i18n'
import AccountDesign from './pages/AccountDesign.vue'

// Keep the review independent of the host site's session, language preference and analytics.
const i18n = createI18n({ lang: 'zh' })
watchEffect(() => {
  document.documentElement.lang = i18n.lang.value
  document.title = i18n.lang.value === 'en' ? 'XBuilder Account · Interactive preview' : 'XBuilder 账号 · 交互预览'
})
const app = createApp({
  render: () => h(UIConfigProvider, { config: getUIConfig(i18n) }, () => h(AccountDesign))
})
app.use(i18n)
app.mount('#app')
