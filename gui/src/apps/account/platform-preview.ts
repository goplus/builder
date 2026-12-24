import '@/polyfills'
import '@/app.css'

import { createApp, h, watchEffect } from 'vue'
import { UIConfigProvider } from '@/components/ui'
import { getUIConfig } from '@/setup/i18n'
import { createI18n } from '@/utils/i18n'
import PlatformDesign from './pages/PlatformDesign.vue'

// Keep the review independent of the host site's session, language preference and analytics.
const i18n = createI18n({ lang: 'zh' })
watchEffect(() => {
  document.documentElement.lang = i18n.lang.value
})
const app = createApp({
  render: () => h(UIConfigProvider, { config: getUIConfig(i18n) }, () => h(PlatformDesign))
})
app.use(i18n)
app.mount('#app')
