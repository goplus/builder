import { type InjectionKey, provide, type Ref, computed, inject, readonly, ref, watchEffect } from 'vue'
import { getCleanupSignal } from '@/utils/disposable'
import { findOverlayRoot } from './overlay-stack'
export { cn, type ClassDictionary, type ClassValue } from './cn'
export {
  createRecipe,
  type SlotClasses,
  type VariantDefinitions,
  type RecipeSelection,
  type RecipeCondition,
  type RecipeConfig,
  type RecipeResult
} from './create-recipe'
export {
  UI_OVERLAY_ROOT_ATTR,
  createOverlayStack,
  findOverlayRoot,
  provideOverlayStack,
  useOverlayRegistration,
  useOverlayStack,
  type OverlayStackEntry,
  type OverlayRegistration,
  type OverlayStack
} from './overlay-stack'

const rootContainerInjectionKey: InjectionKey<Ref<HTMLElement | undefined>> = Symbol('root-container')

/** Provide root container for UI components (basically the root container for the app) */
export function provideRootContainer(containerRef: Ref<HTMLElement | undefined>) {
  provide(rootContainerInjectionKey, containerRef)
}

/** Get root container for UI components (basically the root container for the app) */
export function useRootContainer() {
  const container = inject(rootContainerInjectionKey)
  if (container == null) throw new Error('Root container not provided')
  return container
}

const popupContainerInjectionKey: InjectionKey<Ref<HTMLElement | undefined>> = Symbol('popup-container')

/** Popups use the global overlay container unless a modal or drawer provides a local target. */
export function providePopupContainer(containerRef: Ref<HTMLElement | undefined>) {
  provide(popupContainerInjectionKey, containerRef)
}

/** Get container for all popup content (Dropdown, Tooltip, etc.) */
export function usePopupContainer() {
  const popupContainer = inject(popupContainerInjectionKey)
  if (popupContainer == null) throw new Error('Popup container not provided')
  return popupContainer
}

const popupReadyInjectionKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol('popup-ready')
const defaultPopupReady = readonly(ref(true))

/**
 * Provide readiness for automatic focus to popup content only, excluding its trigger.
 * A popup is ready once positioning and its enter animation have completed.
 * Ancestor popups must also be ready. Reset this when closing or starting another enter.
 * Returns readiness including ancestor constraints.
 */
export function providePopupReady(ready: Readonly<Ref<boolean>>) {
  const parentReady = usePopupReady()
  const popupReady = computed(() => parentReady.value && ready.value)
  provide(popupReadyInjectionKey, popupReady)
  return popupReady
}

/** Readiness of the enclosing popup content; true outside a popup readiness provider. */
export function usePopupReady(): Readonly<Ref<boolean>> {
  return inject(popupReadyInjectionKey, defaultPopupReady)
}

const overlayContainerInjectionKey: InjectionKey<Ref<HTMLElement | undefined>> = Symbol('overlay-container')

/** Provide container for global overlays (modals, drawers and messages) */
export function provideOverlayContainer(containerRef: Ref<HTMLElement | undefined>) {
  provide(overlayContainerInjectionKey, containerRef)
}

/** Get container for global overlays (modals, drawers and messages) */
export function useOverlayContainer() {
  const overlayContainer = inject(overlayContainerInjectionKey)
  if (overlayContainer == null) throw new Error('Overlay container not provided')
  return overlayContainer
}

/** Whether the target is inside a registered popup or modal overlay. Messages are excluded. */
export function isInOverlay(target: EventTarget | null) {
  return findOverlayRoot(target) != null
}

const lastClickEventKey: InjectionKey<Ref<MouseEvent | null>> = Symbol('last-click-event')

export function useProvideLastClickEvent() {
  const lastClickEvent = ref<MouseEvent | null>(null)
  provide(lastClickEventKey, lastClickEvent)

  watchEffect((onCleanup) => {
    const signal = getCleanupSignal(onCleanup)
    document.body.addEventListener('click', (e) => (lastClickEvent.value = e), { capture: true, passive: true, signal })
  })
}

/** Returns the last click event in the page. */
export function useLastClickEvent() {
  const lastClickEvent = inject(lastClickEventKey)
  if (lastClickEvent == null)
    throw new Error('useLastClickEvent() is called without corresponding useProvideLastClickEvent()')
  return lastClickEvent
}
