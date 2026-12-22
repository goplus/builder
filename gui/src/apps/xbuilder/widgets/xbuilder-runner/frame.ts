import '@/polyfills'
import '@/app.css'
import { createApp } from 'vue'
import { setupXBuilder, configureXBuilderApp } from '../../setup'
import { parseOrigin } from './frame-bridge'
import { frameQuery } from './protocol'
import XBuilderRunnerFrame from './XBuilderRunnerFrame.vue'

const query = new URLSearchParams(location.search)

setupXBuilder()
const app = createApp(XBuilderRunnerFrame, {
  owner: query.get(frameQuery.owner) ?? '',
  name: query.get(frameQuery.name) ?? '',
  parentOrigin: parseOrigin(query.get(frameQuery.parentOrigin))
})
configureXBuilderApp(app)
app.mount('#app')
