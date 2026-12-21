<template>
  <div ref="rootEl" class="h-full text-text font-main text-base" :style="cssVariables">
    <slot></slot>
  </div>
</template>

<script lang="ts">
import { inject, type InjectionKey } from 'vue'
import { computedShallowReactive } from '@/utils/utils'
import * as uiVariables from './tokens'
import { getCssVars } from './tokens/utils'
import { provideOverlayStack, provideOverlayContainer, provideRootContainer, useProvideLastClickEvent } from './utils'

const uiVariablesKey: InjectionKey<typeof uiVariables> = Symbol('theme-variables')

export function useUIVariables() {
  const vars = inject(uiVariablesKey)
  if (vars == null) throw new Error('useUIVariables should be called inside of UIConfigProvider')
  return vars
}

// config for UI components' behavior
export type Config = {
  confirmDialog?: {
    cancelText?: string
    confirmText?: string
  }
  empty?: {
    text?: string
  }
  error?: {
    retryText?: string
    backText?: string
  }
}

const configKey: InjectionKey<Config> = Symbol('config')

export function useConfig() {
  const config = inject(configKey)
  if (config == null) throw new Error('useConfig should be called inside of UIConfigProvider')
  return config
}
</script>

<script setup lang="ts">
import { computed, provide, ref } from 'vue'
import { useFullscreenElement } from '@/utils/fullscreen'

const props = defineProps<{
  config?: Config
}>()

provide(uiVariablesKey, uiVariables)
provide(
  configKey,
  computedShallowReactive(() => props.config ?? {})
)

const rootEl = ref<HTMLElement>()
const fullscreen = useFullscreenElement()
const overlayContainer = computed(() => {
  const el = fullscreen.value
  // Independent widgets can share a document. Keep each UI root's overlays within that root.
  if (!(el instanceof HTMLElement) || !rootEl.value?.contains(el)) return rootEl.value
  // Teleport would append children to the iframe tag, not to its content document.
  // Browsers don't render those children, so keep overlays in their usual container.
  if (el instanceof HTMLIFrameElement) return rootEl.value
  return el
})

provideRootContainer(rootEl)
provideOverlayContainer(overlayContainer)
provideOverlayStack()

useProvideLastClickEvent()

const cssVariables = getCssVars('--ui-', uiVariables)
</script>
