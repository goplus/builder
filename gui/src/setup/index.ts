import type { App as VueApp } from 'vue'
import type { Router } from 'vue-router'
import VueKonva from 'vue-konva'
import { setWasmUrl as setDotLottieWasmUrl } from '@lottiefiles/dotlottie-vue'

import { CustomTransformer } from '@/components/editor/game/common/viewer/custom-transformer'
import { createAppState } from '@/utils/app-state'
import { initDeveloperMode } from '@/utils/developer-mode'
import { createSpotlight } from '@/utils/spotlight'

import { configureBaseApp, type AppConfig } from './base'
import { initDayjs } from './dayjs'

export { getUIConfig } from './i18n'
export { configureBaseApp, type AppConfig } from './base'

function initDotLottie() {
  const dotLottiePlayerWasmUrl = new URL('@lottiefiles/dotlottie-web/dist/dotlottie-player.wasm', import.meta.url).href
  setDotLottieWasmUrl(dotLottiePlayerWasmUrl)
}

/** Do general app setup, including shared library init and app-level global state/bootstrap side effects. */
export function setup() {
  initDotLottie()
  initDayjs()
  initDeveloperMode()
}

/** Configure the Vue app by installing plugins, etc. */
export function configureApp(app: VueApp, router: Router | undefined, config: AppConfig) {
  configureBaseApp(app, router, config)
  app.use(VueKonva as any, {
    customNodes: { CustomTransformer }
  })
  app.use(createSpotlight())
  app.use(createAppState())
}
