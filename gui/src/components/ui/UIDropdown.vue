<script lang="ts">
import { inject, type InjectionKey } from 'vue'
import type { PopupPlacement } from './popup'
import type { ClassValue, LayerStack } from './utils'

export type DropdownCtrl = {
  setVisible(visible: boolean): void
}

export const dropdownCtrlKey: InjectionKey<DropdownCtrl> = Symbol('dropdown-ctrl')

export function useDropdown() {
  return inject(dropdownCtrlKey)
}

type OpenClickDropdown = {
  id: number
  close: () => void
}

const dropdownAncestorsKey: InjectionKey<number[]> = Symbol('dropdown-ancestors')
const openClickDropdownsByStack = new WeakMap<LayerStack, Set<OpenClickDropdown>>()

function getOpenClickDropdowns(stack: LayerStack) {
  let set = openClickDropdownsByStack.get(stack)
  if (set == null) {
    set = new Set()
    openClickDropdownsByStack.set(stack, set)
  }
  return set
}

export type Placement = Extract<
  PopupPlacement,
  'top' | 'top-start' | 'top-end' | 'bottom' | 'bottom-start' | 'bottom-end' | 'right-start'
>
export type TriggerType = 'click' | 'hover' | 'manual'
export type Pos = {
  x: number
  y: number
  // Optional size (width & height) is supported when positioned manually.
  // When provided, it behaves like positioning with a sized trigger element.
  width?: number
  height?: number
}
export type Offset = {
  x: number
  y: number
}

export type Props = {
  placement?: Placement
  trigger?: TriggerType
  visible?: boolean
  pos?: Pos
  offset?: Offset
  disabled?: boolean
  class?: ClassValue
}
</script>

<script setup lang="ts">
import { computed, onScopeDispose, provide, ref, useSlots, watch, watchEffect, type CSSProperties } from 'vue'
import { timeout } from '@/utils/utils'
import { getCleanupSignal } from '@/utils/disposable'
import { cn, useLayerRegistration, useLayerStack, usePopupContainer } from './utils'
import {
  PopupRenderTrigger,
  PopupReadyProvider,
  type PopupTriggerHandle,
  renderPopupTrigger,
  resolveTriggerElement,
  useFloatingPopup
} from './popup'

const HOVER_OPEN_DELAY = 100
const HOVER_CLOSE_DELAY = 100

defineOptions({
  name: 'UIDropdown',
  inheritAttrs: false
})

const props = withDefaults(defineProps<Props>(), {
  placement: 'bottom',
  trigger: 'hover',
  visible: undefined,
  pos: undefined,
  offset: () => ({ x: 0, y: 8 }),
  disabled: false,
  class: undefined
})

const emit = defineEmits<{
  'update:visible': [boolean]
  clickOutside: [MouseEvent]
}>()
const slots = useSlots()
const attachTo = usePopupContainer()

// Uncontrolled dropdowns keep their own visible state, while controlled callers
// can still drive visibility through `v-model:visible`.
const internalVisibleRef = ref(false)
const visibleComputed = computed(() => props.visible ?? internalVisibleRef.value)
// Register the dropdown in the shared popup stack so ESC/outside-click logic can
// reason about the current topmost popup and its live DOM anchors.
const layerStack = useLayerStack()
const popup = useLayerRegistration(visibleComputed)
const ancestorDropdownIds = inject(dropdownAncestorsKey, [])
provide(dropdownAncestorsKey, [...ancestorDropdownIds, popup.id])
const {
  referenceRef: triggerRef,
  floatingRef: contentRef,
  floatingStyle
} = useFloatingPopup({
  visible: visibleComputed,
  placement: computed(() => props.placement),
  offset: computed(() => props.offset),
  virtualAnchor: computed(() => props.pos ?? null)
})
const entering = ref(false)
// Positioning initially hides the content; enter transforms can still move the input afterward.
// Wait for its final position to avoid native suggestion misalignment, accepting the short autofocus delay.
const popupReady = computed(() => visibleComputed.value && floatingStyle.value != null && !entering.value)

const rootClass = computed(() => cn('fixed z-1000 overflow-hidden rounded-md bg-grey-100 shadow-sm', props.class))
const popupStyle = computed(
  () =>
    ({
      left: '0px',
      top: '0px',
      visibility: floatingStyle.value == null ? 'hidden' : 'visible',
      ...floatingStyle.value
    }) satisfies CSSProperties
)

function handleUpdateVisible(show: boolean) {
  if (show === visibleComputed.value) return
  emit('update:visible', show)
  internalVisibleRef.value = show
}

function setVisible(visible: boolean) {
  // Keep this as the last safety net for delayed/programmatic openings (for
  // example a queued hover-open timer or an injected dropdown controller call).
  // Disabled dropdowns should not re-open themselves, but we still allow forced
  // closing so callers and internal handlers can collapse an already-open popup.
  if (visible && props.disabled) return
  handleUpdateVisible(visible)
}

provide(dropdownCtrlKey, { setVisible })

const openClickEntry: OpenClickDropdown = {
  id: popup.id,
  close: () => setVisible(false)
}

watch(
  () => props.trigger === 'click' && visibleComputed.value,
  (isOpenClick, _, onCleanup) => {
    if (!isOpenClick) return
    const openClickDropdowns = getOpenClickDropdowns(layerStack)
    for (const entry of Array.from(openClickDropdowns)) {
      if (entry === openClickEntry || ancestorDropdownIds.includes(entry.id)) continue
      entry.close()
    }
    openClickDropdowns.add(openClickEntry)
    onCleanup(() => {
      openClickDropdowns.delete(openClickEntry)
    })
  },
  { immediate: true }
)

function setTriggerRef(target: Element | { $el?: Node } | null) {
  triggerRef.value = resolveTriggerElement(target)
}

const hoverOpenTimerRef = ref<number | null>(null)
const hoverCloseTimerRef = ref<number | null>(null)

function clearTimer(timerRef: typeof hoverOpenTimerRef) {
  if (timerRef.value == null) return
  window.clearTimeout(timerRef.value)
  timerRef.value = null
}

function scheduleOpen() {
  clearTimer(hoverCloseTimerRef)
  clearTimer(hoverOpenTimerRef)
  // Hover-triggered dropdowns intentionally open a little later to avoid flicker
  // while the pointer is just passing across the trigger.
  hoverOpenTimerRef.value = window.setTimeout(() => {
    setVisible(true)
  }, HOVER_OPEN_DELAY)
}

function scheduleClose() {
  clearTimer(hoverOpenTimerRef)
  clearTimer(hoverCloseTimerRef)
  // Mirror the delayed close so the user can move from trigger into content
  // without the dropdown collapsing in between.
  hoverCloseTimerRef.value = window.setTimeout(() => {
    setVisible(false)
  }, HOVER_CLOSE_DELAY)
}

function handleTriggerClick() {
  if (props.trigger !== 'click' || props.disabled) return
  setVisible(!visibleComputed.value)
}

function handleTriggerMouseenter() {
  if (props.trigger !== 'hover' || props.disabled) return
  scheduleOpen()
}

function handleTriggerMouseleave() {
  if (props.trigger !== 'hover') return
  scheduleClose()
}

function handleContentMouseenter() {
  if (props.trigger !== 'hover' || props.disabled) return
  clearTimer(hoverCloseTimerRef)
  setVisible(true)
}

function handleContentMouseleave() {
  if (props.trigger !== 'hover') return
  scheduleClose()
}

onScopeDispose(() => {
  clearTimer(hoverOpenTimerRef)
  clearTimer(hoverCloseTimerRef)
})

watch(
  () => props.disabled,
  (disabled) => {
    if (!disabled) return
    clearTimer(hoverOpenTimerRef)
    clearTimer(hoverCloseTimerRef)
    // In uncontrolled mode, disabling the dropdown should collapse it right away.
    // Controlled mode stays source-of-truth driven by the parent component.
    if (props.visible == null) internalVisibleRef.value = false
  },
  { immediate: true }
)

watchEffect(async (onCleanup) => {
  if (!visibleComputed.value || !popup.isTopmost.value) return

  let ignoreClick = false

  function handlePointerDown(e: PointerEvent) {
    ignoreClick = isEventInsideCurrentDropdown(e, triggerRef.value, contentRef.value)
  }

  function handlePointerUp(e: PointerEvent) {
    ignoreClick ||= isEventInsideCurrentDropdown(e, triggerRef.value, contentRef.value)
  }

  function handlePointerCancel() {
    ignoreClick = true
  }

  // Close the dropdown when user clicks outside of it.
  function handleDocumentClick(e: MouseEvent) {
    // A drag across the content boundary can target an outside ancestor with its click.
    const ignoreGesture = ignoreClick
    ignoreClick = false
    if (ignoreGesture) return
    // Ignore clicks that belong to the current trigger/content pair. Nested
    // dropdowns register separately, so their own stack entry handles itself.
    if (isEventInsideCurrentDropdown(e, triggerRef.value, contentRef.value)) return
    setVisible(false)
    emit('clickOutside', e)
  }

  // Close the dropdown when user presses ESC.
  function handleDocumentKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    // Only the topmost open dropdown installs this listener, so ESC peels off
    // the current popup layer instead of closing every dropdown at once.
    setVisible(false)
  }

  const signal = getCleanupSignal(onCleanup)
  window.addEventListener('keydown', handleDocumentKeydown, { signal })

  // Delay the outside-click listener to the next macro task.
  // This avoids a timing issue with manual control: a caller may open the dropdown on
  // event `mouseup`, and the document `click` event from the same click interaction would
  // trigger `handleDocumentClick` here and immediately close the dropdown again.
  await timeout(0)
  if (signal.aborted) return
  const options = { capture: true, signal }
  document.addEventListener('pointerdown', handlePointerDown, options)
  document.addEventListener('pointerup', handlePointerUp, options)
  document.addEventListener('pointercancel', handlePointerCancel, options)
  document.addEventListener('click', handleDocumentClick, options)
})

const exposed: PopupTriggerHandle & { setVisible(visible: boolean): void } = {
  setVisible,
  triggerEl: triggerRef
}

defineExpose(exposed)

// Unlike UITooltip, dropdown is not meant to be a transparent trigger
// decorator. It owns explicit trigger modes (click / hover / manual), so we
// only attach the internal trigger handlers/ref here instead of forwarding all
// arbitrary attrs/listeners from <UIDropdown> onto the trigger slot node.
const triggerProps = computed(() => {
  const common = {
    ref: setTriggerRef
  }
  if (props.trigger === 'click') {
    return {
      ...common,
      onClick: handleTriggerClick
    }
  }
  if (props.trigger === 'hover') {
    return {
      ...common,
      onMouseenter: handleTriggerMouseenter,
      onMouseleave: handleTriggerMouseleave
    }
  }
  return common
})

// Normalize the trigger slot into a single renderable node so internal trigger
// listeners/ref wiring can be attached consistently across native and component triggers.
function renderTriggerNode() {
  return renderPopupTrigger(slots.trigger?.(), triggerProps.value)
}

function isEventInsideCurrentDropdown(event: MouseEvent, triggerEl: Element | null, contentEl: HTMLElement | null) {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  if (triggerEl != null && path.includes(triggerEl)) return true
  if (contentEl != null && path.includes(contentEl)) return true
  const target = event.target
  if (!(target instanceof Node)) return false
  return (triggerEl != null && triggerEl.contains(target)) || (contentEl != null && contentEl.contains(target))
}
</script>

<template>
  <PopupRenderTrigger :render-node="renderTriggerNode" />

  <Teleport v-if="attachTo != null" :to="attachTo">
    <Transition name="ui-popup-scale-fade" @before-enter="entering = true" @after-enter="entering = false">
      <div
        v-if="visibleComputed"
        v-bind="popup.rootAttrs"
        ref="contentRef"
        :class="rootClass"
        :style="popupStyle"
        @mouseenter="handleContentMouseenter"
        @mouseleave="handleContentMouseleave"
      >
        <PopupReadyProvider :ready="popupReady">
          <slot></slot>
        </PopupReadyProvider>
      </div>
    </Transition>
  </Teleport>
</template>
