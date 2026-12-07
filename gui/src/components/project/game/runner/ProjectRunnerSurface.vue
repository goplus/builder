<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { untilNotNull } from '@/utils/utils'
import { useContentSize } from '@/utils/dom'
import { useMessageHandle } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import { UIButton, UIIcon, UITooltip, providePopupContainer } from '@/components/ui'
import ProjectRunner from './ProjectRunner.vue'
import { getFullscreenToolbarOrientation } from './fullscreen-toolbar'
import type { SpxExecutionLocation, SpxLog } from './spx-log'

type RunnerState = 'initial' | 'loading' | 'running'

const props = withDefaults(
  defineProps<{
    project: GameProject
    trackExecutionLocation?: boolean
    fullscreen?: boolean
    onRun?: () => void | Promise<void>
    runLoading?: boolean
    onRerun?: () => void | Promise<void>
    rerunLoading?: boolean
    onStop?: () => void | Promise<void>
    stopLoading?: boolean
    runnerState?: RunnerState
  }>(),
  {
    fullscreen: false,
    onRun: undefined,
    runLoading: false,
    onRerun: undefined,
    rerunLoading: false,
    onStop: undefined,
    stopLoading: false,
    runnerState: 'running' as RunnerState
  }
)

const emit = defineEmits<{
  'update:fullscreen': [value: boolean]
  start: []
  exit: [code: number]
  log: [log: SpxLog]
  executionLocations: [locations: readonly SpxExecutionLocation[]]
}>()

const runnerRef = ref<InstanceType<typeof ProjectRunner>>()
const rootRef = ref<HTMLDivElement>()
const wrapperRef = ref<HTMLDivElement>()
const toolbarRef = ref<HTMLDivElement | null>(null)
const toolbarMetricsRef = ref<HTMLDivElement | null>(null)
const overlayActive = ref(false)
const toolbarPinned = ref(false)
const toolbarHovered = ref(false)
const toolbarFocused = ref(false)
const toolbarDragging = ref(false)
const viewportSize = useContentSize(() => wrapperRef.value ?? null)
const toolbarSize = useContentSize(toolbarMetricsRef)
providePopupContainer(rootRef)

let fullscreenOpener: HTMLElement | null = null
let fullscreenOpenerParent: HTMLElement | null = null
let focusToolbarOnOpen = false
let fullscreenPending = false
let disposed = false
let fullscreenChangeToken = 0
let dragStart: { pointerId: number; x: number; y: number; pinned: boolean } | null = null
let dragConsumedClick = false
let dragClickTimer: ReturnType<typeof setTimeout> | null = null

const toolbarOrientation = computed(() => {
  const viewport = viewportSize.value
  const size = toolbarSize.value
  if (viewport == null || size == null) return null
  return getFullscreenToolbarOrientation(viewport, runnerAspectRatio.value, { right: size.width, top: size.height })
})
const toolbarOpen = computed(
  () => toolbarPinned.value || (toolbarOrientation.value != null && toolbarHovered.value) || toolbarFocused.value
)

function focusToolbar(edge: 'first' | 'last') {
  toolbarFocused.value = true
  const buttons = toolbarRef.value?.querySelectorAll<HTMLButtonElement>('.header button:not(:disabled)')
  const target = buttons?.[edge === 'first' ? 0 : buttons.length - 1] ?? wrapperRef.value
  target?.focus({ preventScroll: true })
}

function resetToolbarDrag() {
  dragStart = null
  toolbarDragging.value = false
  dragConsumedClick = false
  if (dragClickTimer != null) clearTimeout(dragClickTimer)
  dragClickTimer = null
}

async function handleFullscreenChange() {
  const root = rootRef.value
  if (root == null || disposed) return
  const doc = root.ownerDocument
  const active = doc.fullscreenElement != null && root.contains(doc.fullscreenElement)
  if (active === overlayActive.value) return
  const token = ++fullscreenChangeToken
  overlayActive.value = active
  toolbarPinned.value = false
  toolbarHovered.value = false
  toolbarFocused.value = false
  resetToolbarDrag()
  emit('update:fullscreen', active)
  await nextTick()
  if (disposed || token !== fullscreenChangeToken) return

  const focused = doc.activeElement
  const wrapper = wrapperRef.value
  if (active) {
    if (focused != null && focused !== root && focused !== wrapper && root.contains(focused)) return
    wrapper?.focus({ preventScroll: true })
    if (focusToolbarOnOpen) focusToolbar('first')
    return
  }

  if (focused === doc.body || focused == null || root.contains(focused)) {
    const opener = fullscreenOpener
    const replacement =
      opener != null && !opener.isConnected
        ? fullscreenOpenerParent?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        : null
    const target =
      opener?.isConnected && !opener.matches(':disabled')
        ? opener
        : replacement ?? root.querySelector<HTMLButtonElement>('.runner-area button:not(:disabled)') ?? wrapper
    target?.focus({ preventScroll: true })
  }
  fullscreenOpener = null
  fullscreenOpenerParent = null
}

onMounted(() => rootRef.value?.ownerDocument.addEventListener('fullscreenchange', handleFullscreenChange))
onBeforeUnmount(() => {
  disposed = true
  rootRef.value?.ownerDocument.removeEventListener('fullscreenchange', handleFullscreenChange)
  resetToolbarDrag()
  if (overlayActive.value) emit('update:fullscreen', false)
})

const { fn: enterFullscreen } = useMessageHandle(
  async (event: MouseEvent) => {
    const root = rootRef.value
    if (root == null || fullscreenPending || overlayActive.value) return
    fullscreenOpener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
    fullscreenOpenerParent = fullscreenOpener?.parentElement ?? null
    focusToolbarOnOpen = event.detail === 0
    fullscreenPending = true
    try {
      // Request within the click handler to retain the browser's user activation.
      await root.requestFullscreen({ navigationUI: 'hide' })
    } catch (error) {
      fullscreenOpener = null
      fullscreenOpenerParent = null
      if (!disposed) throw error
    } finally {
      fullscreenPending = false
    }
  },
  { en: 'Failed to enter full screen', zh: '进入全屏失败' }
)

const { fn: closeFullscreen } = useMessageHandle(
  async () => {
    const root = rootRef.value
    if (
      root != null &&
      root.ownerDocument.fullscreenElement != null &&
      root.contains(root.ownerDocument.fullscreenElement)
    ) {
      await root.ownerDocument.exitFullscreen()
    }
  },
  { en: 'Failed to exit full screen', zh: '退出全屏失败' }
)

watch(
  () => props.fullscreen,
  (value) => {
    if (!value && overlayActive.value) void closeFullscreen()
  }
)

function hideToolbar() {
  toolbarPinned.value = false
  toolbarHovered.value = false
  toolbarFocused.value = false
  wrapperRef.value?.focus({ preventScroll: true })
}

function handleToolbarHover(event: PointerEvent) {
  if (event.pointerType === 'mouse' && toolbarOrientation.value != null) toolbarHovered.value = true
}

function handleToolbarFocusOut(event: FocusEvent) {
  if (!(event.relatedTarget instanceof Node) || !toolbarRef.value?.contains(event.relatedTarget)) {
    toolbarFocused.value = false
  }
}

function handleTriggerClick() {
  if (dragConsumedClick) return
  if (toolbarOpen.value) hideToolbar()
  else toolbarPinned.value = true
}

function handleDragStart(event: PointerEvent) {
  if (event.button !== 0) return
  dragStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, pinned: toolbarPinned.value }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function handleDragMove(event: PointerEvent) {
  if (dragStart == null || dragStart.pointerId !== event.pointerId) return
  const distance = toolbarOrientation.value !== 'top' ? dragStart.x - event.clientX : event.clientY - dragStart.y
  if (distance < 5) return
  toolbarDragging.value = true
  toolbarPinned.value = true
}

function handleDragEnd(event: PointerEvent) {
  if (dragStart == null || dragStart.pointerId !== event.pointerId) return
  const target = event.currentTarget as HTMLElement
  if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId)
  dragStart = null
  if (!toolbarDragging.value) return
  toolbarDragging.value = false
  // Ignore the synthetic click that follows a completed drag.
  dragConsumedClick = true
  if (dragClickTimer != null) clearTimeout(dragClickTimer)
  dragClickTimer = setTimeout(() => (dragConsumedClick = false), 0)
}

function handleDragCancel(event: PointerEvent) {
  if (dragStart == null || dragStart.pointerId !== event.pointerId) return
  const pinned = dragStart.pinned
  handleDragEnd(event)
  toolbarPinned.value = pinned
}

const runnerState = computed<RunnerState>(() => props.runnerState ?? 'running')
const runnerAspectRatio = computed(() => {
  const { width, height } = props.project.viewportSize
  return width / height
})

const handleInternalRun = useMessageHandle(() => runnerRef.value?.run(), {
  en: 'Failed to run project',
  zh: '运行项目失败'
})

const handleInternalRerun = useMessageHandle(() => runnerRef.value?.rerun(), {
  en: 'Failed to rerun project',
  zh: '重新运行项目失败'
})

const handleInternalStop = useMessageHandle(() => runnerRef.value?.stop(), {
  en: 'Failed to stop project',
  zh: '停止项目失败'
})

const runHandler = computed(() => props.onRun ?? handleInternalRun.fn)
const runButtonLoading = computed(() => (props.onRun != null ? props.runLoading : handleInternalRun.isLoading.value))

const rerunHandler = computed(() => props.onRerun ?? handleInternalRerun.fn)
const rerunButtonLoading = computed(() =>
  props.onRerun != null ? props.rerunLoading : handleInternalRerun.isLoading.value
)

const stopHandler = computed(() => props.onStop ?? handleInternalStop.fn)
const stopButtonLoading = computed(() =>
  props.onStop != null ? props.stopLoading : handleInternalStop.isLoading.value
)

function handleRunClick() {
  const fn = runHandler.value
  if (fn == null) return
  return fn()
}

function handleRerunClick() {
  const fn = rerunHandler.value
  if (fn == null) return
  return fn()
}

function handleStopClick() {
  const fn = stopHandler.value
  if (fn == null) return
  return fn()
}

defineExpose({
  enterFullscreen,
  async run() {
    const runner = await untilNotNull(runnerRef)
    return runner.run()
  },
  async stop() {
    const runner = runnerRef.value
    if (runner == null) throw new Error('Runner is not available')
    return runner.stop()
  },
  async rerun() {
    const runner = runnerRef.value
    if (runner == null) throw new Error('Runner is not available')
    return runner.rerun()
  }
})
</script>

<template>
  <div
    ref="rootRef"
    v-radar="{
      name: 'project-runner-surface',
      label: project.displayName,
      desc: 'Container hosting project runner'
    }"
    class="project-runner-surface"
    v-bind="overlayActive ? { role: 'dialog', 'aria-modal': 'true' } : {}"
    :class="{ fullscreen: overlayActive }"
  >
    <!-- Keep Tab navigation inside fullscreen while letting the game handle its own keys. -->
    <span v-if="overlayActive" class="sr-only" tabindex="0" @focus="focusToolbar('last')"></span>
    <div
      ref="wrapperRef"
      class="runner-wrapper"
      tabindex="-1"
      :class="{ fullscreen: overlayActive }"
      :style="{ '--runner-aspect-ratio': runnerAspectRatio }"
    >
      <div
        v-if="overlayActive"
        ref="toolbarRef"
        class="toolbar-zone"
        :class="[
          toolbarOrientation ?? 'right',
          { pinned: toolbarPinned, open: toolbarOpen, 'no-space': toolbarOrientation == null }
        ]"
        @pointerleave="toolbarHovered = false"
        @focusout="handleToolbarFocusOut"
      >
        <button
          v-radar="{
            name: 'fullscreen-controls-trigger',
            label: toolbarOpen
              ? $t({ en: 'Hide fullscreen controls', zh: '隐藏全屏工具栏' })
              : $t({ en: 'Show fullscreen controls', zh: '显示全屏工具栏' }),
            desc: 'Hover or drag inward to show controls; click to toggle them'
          }"
          type="button"
          class="toolbar-reveal rounded-full text-title"
          :class="{ expanded: toolbarOpen }"
          :aria-expanded="toolbarOpen"
          @pointerenter="handleToolbarHover"
          @pointerdown="handleDragStart"
          @pointermove="handleDragMove"
          @pointerup="handleDragEnd"
          @pointercancel="handleDragCancel"
          @click="handleTriggerClick"
        >
          <UIIcon type="angleLeft" class="toolbar-reveal-icon shrink-0" aria-hidden="true" />
        </button>
        <div class="header rounded-full">
          <div class="toolbar-title truncate text-center">
            {{ project.displayName }}
          </div>
          <div class="toolbar-actions flex gap-md whitespace-nowrap">
            <UITooltip v-if="runnerState === 'initial'">
              <template #trigger>
                <UIButton
                  v-radar="{
                    name: 'run-button',
                    label: $t({ en: 'Run', zh: '运行' }),
                    desc: 'Click to run the project in overlay'
                  }"
                  type="neutral"
                  size="large"
                  icon="playHollow"
                  class="toolbar-action fullscreen-compact-action rounded-full enabled:text-title"
                  :loading="runButtonLoading"
                  @click="handleRunClick"
                >
                  <span class="fullscreen-action-text">{{ $t({ en: 'Run', zh: '运行' }) }}</span>
                </UIButton>
              </template>
              {{ $t({ en: 'Run', zh: '运行' }) }}
            </UITooltip>
            <UIButton
              v-else
              v-radar="{
                name: 'rerun-button',
                label: $t({ en: 'Rerun', zh: '重新运行' }),
                desc: 'Click to rerun the project in overlay'
              }"
              type="neutral"
              size="large"
              class="toolbar-action fullscreen-compact-action rounded-full enabled:text-title"
              icon="rotate"
              :disabled="runnerState !== 'running' || stopButtonLoading"
              :loading="rerunButtonLoading && !stopButtonLoading"
              @click="handleRerunClick"
            >
              <span class="fullscreen-action-text">{{ $t({ en: 'Rerun', zh: '重新运行' }) }}</span>
            </UIButton>
            <UIButton
              v-if="runnerState !== 'initial'"
              v-radar="{
                name: 'stop-button',
                label: $t({ en: 'Stop', zh: '停止' }),
                desc: 'Click to stop the project'
              }"
              class="toolbar-action fullscreen-compact-action rounded-full enabled:text-title"
              type="neutral"
              size="large"
              icon="end"
              :loading="stopButtonLoading"
              @click="handleStopClick"
            >
              <span class="fullscreen-action-text">{{ $t({ en: 'Stop', zh: '停止' }) }}</span>
            </UIButton>
            <UITooltip>
              <template #trigger>
                <UIButton
                  v-radar="{
                    name: 'exit-full-screen-button',
                    label: $t({ en: 'Exit full screen', zh: '退出全屏' }),
                    desc: 'Click to exit full screen'
                  }"
                  type="neutral"
                  size="large"
                  shape="square"
                  icon="exitFullScreen"
                  class="toolbar-action fullscreen-exit rounded-full enabled:text-title"
                  @click="closeFullscreen"
                ></UIButton>
              </template>
              {{ $t({ en: 'Exit full screen', zh: '退出全屏' }) }}
            </UITooltip>
          </div>
        </div>
      </div>
      <div ref="toolbarMetricsRef" class="toolbar-metrics" aria-hidden="true"></div>
      <div class="runner-area">
        <ProjectRunner
          ref="runnerRef"
          :track-execution-location="props.trackExecutionLocation"
          class="runner"
          :project="project"
          @start="emit('start')"
          @log="emit('log', $event)"
          @execution-locations="emit('executionLocations', $event)"
          @exit="emit('exit', $event)"
        />
        <slot name="inline-overlay" />
      </div>
      <span v-if="overlayActive" class="sr-only" tabindex="0" @focus="focusToolbar('first')"></span>
    </div>
  </div>
</template>

<style scoped>
.project-runner-surface,
.runner-wrapper,
.runner-area {
  position: relative;
  width: 100%;
  height: 100%;
}

.runner-wrapper {
  --toolbar-border-width: 1px;
  --toolbar-width: calc(var(--ui-line-height-lg) + 2 * var(--ui-spacing-sm) + 2 * var(--toolbar-border-width));
  --toolbar-height: var(--toolbar-width);
  --toolbar-trigger-length: 64px;
  --toolbar-trigger-size: var(--ui-spacing-xl);
  --toolbar-menu-gap: var(--ui-spacing-lg);
  --toolbar-menu-offset: calc(var(--toolbar-trigger-size) + var(--toolbar-menu-gap));
  --toolbar-surface: color-mix(in srgb, var(--ui-color-grey-100) 55%, transparent);
  --toolbar-edge: color-mix(in srgb, var(--ui-color-title) 25%, transparent);
}

.project-runner-surface:fullscreen,
.runner-wrapper.fullscreen {
  background-color: var(--ui-color-grey-300);
}

.runner-wrapper.fullscreen {
  position: fixed;
  z-index: 100;
  inset: 0;
  container-type: size;
}

.toolbar-metrics {
  position: absolute;
  width: calc(var(--toolbar-width) + var(--ui-spacing-md) + var(--toolbar-menu-offset));
  height: calc(var(--toolbar-height) + var(--ui-spacing-md) + var(--toolbar-menu-offset));
  visibility: hidden;
  pointer-events: none;
}

.toolbar-zone {
  position: absolute;
  z-index: 3;
  pointer-events: none;
}

.toolbar-zone.open {
  pointer-events: auto;
}

.toolbar-zone.right {
  top: 50%;
  right: 0;
  width: calc(var(--toolbar-width) + var(--toolbar-menu-offset));
  padding-right: var(--toolbar-menu-offset);
  translate: 0 -50%;
}

.toolbar-zone.top {
  top: 0;
  left: var(--ui-spacing-md);
  right: var(--ui-spacing-md);
  height: calc(var(--toolbar-height) + var(--toolbar-menu-offset));
  padding-top: var(--toolbar-menu-offset);
}

.toolbar-reveal {
  position: absolute;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: var(--toolbar-border-width) solid var(--toolbar-edge);
  background-color: var(--toolbar-surface);
  box-shadow: var(--ui-box-shadow-control);
  backdrop-filter: blur(var(--ui-spacing-xl));
  cursor: grab;
  pointer-events: auto;
  touch-action: none;
}

.right .toolbar-reveal {
  top: 50%;
  right: 0;
  width: var(--toolbar-trigger-size);
  height: var(--toolbar-trigger-length);
  translate: 0 -50%;
}

.top .toolbar-reveal {
  top: 0;
  left: 50%;
  width: var(--toolbar-trigger-length);
  height: var(--toolbar-trigger-size);
  translate: -50% 0;
}

.toolbar-reveal.expanded .toolbar-reveal-icon {
  rotate: 180deg;
}

.top .toolbar-reveal-icon {
  rotate: -90deg;
}

.top .toolbar-reveal.expanded .toolbar-reveal-icon {
  rotate: 90deg;
}

.toolbar-reveal:hover {
  background-color: color-mix(in srgb, var(--ui-color-grey-100) 70%, transparent);
}

.toolbar-reveal:focus-visible {
  border-color: var(--ui-color-primary-600);
  outline: none;
}

.header {
  position: relative;
  z-index: 2;
  display: flex;
  gap: var(--ui-spacing-md);
  padding: var(--ui-spacing-sm);
  border: var(--toolbar-border-width) solid var(--toolbar-edge);
  box-shadow: var(--ui-box-shadow-sm);
  color: var(--ui-color-title);
  background-color: var(--toolbar-surface);
  backdrop-filter: blur(var(--ui-spacing-xl));
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}

.right .header {
  flex-direction: column;
  width: var(--toolbar-width);
  max-height: calc(100cqh - 2 * var(--ui-spacing-md));
  overflow-y: auto;
  transform: translateX(calc(100% + var(--ui-spacing-md)));
}

.right .toolbar-actions {
  flex-direction: column;
}

.right .toolbar-actions :deep(button) {
  width: 100%;
  padding-inline: 0;
}

.right .toolbar-title,
.right .fullscreen-action-text {
  display: none;
}

.top .header {
  align-items: center;
  width: fit-content;
  max-width: 100%;
  height: var(--toolbar-height);
  margin-inline: auto;
  transform: translateY(calc(-100% - var(--ui-spacing-md)));
}

.top .toolbar-title {
  flex: 1;
  min-width: 0;
  max-width: 24ch;
}

.toolbar-title {
  font-size: var(--ui-font-size-base);
}

.toolbar-action {
  position: relative;
  background-color: transparent;
  border-color: transparent;
}

.toolbar-action:enabled:hover,
.toolbar-action:focus-visible {
  background-color: color-mix(in srgb, var(--ui-color-title) 7%, transparent);
}

.toolbar-action:enabled:active {
  background-color: color-mix(in srgb, var(--ui-color-title) 12%, transparent);
}

.toolbar-action:focus-visible {
  border-color: var(--ui-color-primary-600);
}

.toolbar-actions .toolbar-action + .toolbar-action::before {
  content: '';
  position: absolute;
  background-color: color-mix(in srgb, var(--ui-color-title) 18%, transparent);
  pointer-events: none;
}

.right .toolbar-actions .toolbar-action + .toolbar-action::before {
  top: calc(-1 * (var(--ui-spacing-sm) + var(--toolbar-border-width)));
  left: 50%;
  width: var(--ui-spacing-xl);
  height: var(--toolbar-border-width);
  translate: -50% 0;
}

.top .toolbar-actions .toolbar-action + .toolbar-action::before {
  top: 50%;
  left: calc(-1 * (var(--ui-spacing-sm) + var(--toolbar-border-width)));
  width: var(--toolbar-border-width);
  height: var(--ui-spacing-xl);
  translate: 0 -50%;
}

.toolbar-zone.open .header,
.toolbar-zone:has(.header :focus-visible) .header {
  opacity: 1;
  pointer-events: auto;
  transform: none;
}

@container (max-width: 440px) {
  .top .fullscreen-compact-action {
    width: var(--ui-line-height-lg);
    padding-inline: 0;
    justify-content: center;
  }

  .top .fullscreen-action-text,
  .top .toolbar-title {
    display: none;
  }

  .top .toolbar-actions {
    margin-left: auto;
  }
}

.runner-area .runner {
  width: 100%;
  height: 100%;
  border-radius: var(--ui-border-radius-md);
  overflow: hidden;
}

.project-runner-surface.fullscreen .runner-area {
  display: flex;
  align-items: center;
  justify-content: center;
  container-type: size;
}

.project-runner-surface.fullscreen .runner {
  width: min(100cqw, 100cqh * var(--runner-aspect-ratio));
  height: auto;
  aspect-ratio: var(--runner-aspect-ratio);
}
</style>
