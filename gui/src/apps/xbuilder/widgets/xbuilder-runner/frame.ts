import '@/polyfills'
import '@/app.css'
import { createApp } from 'vue'
import { setupXBuilderBase, configureXBuilderBaseApp } from '../../setup-base'
import { parseOrigin } from './frame-bridge'
import { frameQuery } from './protocol'
import XBuilderRunnerFrame from './XBuilderRunnerFrame.vue'

const query = new URLSearchParams(location.search)

setupXBuilderBase()
const app = createApp(XBuilderRunnerFrame, {
  owner: query.get(frameQuery.owner) ?? '',
  name: query.get(frameQuery.name) ?? '',
  parentOrigin: parseOrigin(query.get(frameQuery.parentOrigin))
})
configureXBuilderBaseApp(app)
app.mount('#app')
