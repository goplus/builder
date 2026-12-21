import type { App as VueApp } from 'vue'
import VueKonva from 'vue-konva'

import { CustomTransformer } from '@/components/editor/game/common/viewer/custom-transformer'
import { createAppState } from '@/utils/app-state'
import { createSpotlight } from '@/utils/spotlight'

export { getUIConfig } from './i18n'
export { setup, configureBaseApp, type AppConfig } from './base'

/** Install plugins needed by the full app but not by lightweight pages such as widget frames. */
export function configureFullApp(app: VueApp) {
  app.use(VueKonva as any, {
    customNodes: { CustomTransformer }
  })
  app.use(createSpotlight())
  app.use(createAppState())
}
