<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { timeout, untilNotNull } from '@/utils/utils'
import { useMessageHandle } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import { UIButton, UITooltip } from '@/components/ui'
import ProjectRunner from './ProjectRunner.vue'
import type { SpxExecutionLocation, SpxLog } from './spx-log'

type RunnerState = 'initial' | 'loading' | 'running'

const props = withDefaults(
  defineProps<{
    project: GameProject
    trackExecutionLocation?: boolean
    fullscreen?: boolean
    inlineAnchor?: () => HTMLElement | null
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
    inlineAnchor: undefined,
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
const toolbarPinned = ref(false)
const overlayActive = ref(false)
const overlayVisible = ref(false)
const initialLoading = ref(false)
const overlayTransitionSuspended = ref(false)
const overlayClosing = ref(false)
const overlayOpening = ref(false)
const overlayCollapsedScaleX = ref(0.6)
const overlayCollapsedScaleY = ref(0.6)
const overlayCollapsedTranslateX = ref(0)
const overlayCollapsedTranslateY = ref(0)
const overlayTransitionDuration = 400
type InlineMetrics = {
  translateX: number
  translateY: number
  scaleX: number
  scaleY: number
  width: number
  height: number
}
const inlineMetrics = shallowRef<InlineMetrics | null>(null)

type OverlayTransform = {
  scaleX: number
  scaleY: number
  translateX: number
  translateY: number
}

const overlayTransform = computed<OverlayTransform>(() => {
  if (!overlayActive.value) {
    return {
      scaleX: 1,
      scaleY: 1,
      translateX: 0,
      translateY: 0
    }
  }

  const suspended = overlayTransitionSuspended.value
  const visible = overlayVisible.value
  const collapsed = {
    scaleX: overlayCollapsedScaleX.value,
    scaleY: overlayCollapsedScaleY.value,
    translateX: overlayCollapsedTranslateX.value,
    translateY: overlayCollapsedTranslateY.value
  }

  if (suspended || !visible) return collapsed

  return {
    scaleX: 1,
    scaleY: 1,
    translateX: 0,
    translateY: 0
  }
})

let overlayTransitionToken = 0
let fullscreenOpener: HTMLElement | null = null
let focusToolbarOnOpen = false

function focusToolbar(edge: 'first' | 'last') {
  const buttons = toolbarRef.value?.querySelectorAll<HTMLButtonElement>('.header button:not(:disabled)')
  const target = buttons?.[edge === 'first' ? 0 : buttons.length - 1] ?? wrapperRef.value
  target?.focus({ preventScroll: true })
}

function waitForAnimationFrame() {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve())
      return
    }
    resolve()
  })
}

function clampScale(value: number) {
  if (!Number.isFinite(value)) return 0.01
  if (value <= 0) return 0.01
  if (value > 10) return 10
  return value
}

function getInlineRect() {
  const anchor = props.inlineAnchor?.()
  if (anchor != null) {
    const rect = anchor.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return rect
  }

  if (!overlayActive.value) {
    const runnerEl = (runnerRef.value?.$el as HTMLElement | undefined) ?? null
    if (runnerEl != null) {
      const rect = runnerEl.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) return rect
    }

    const wrapper = wrapperRef.value
    if (wrapper != null) {
      const rect = wrapper.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) return rect
    }

    const root = rootRef.value
    if (root != null) {
      const rect = root.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) return rect
    }
  }

  const root = rootRef.value
  if (root != null) {
    const rect = root.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return rect
  }

  return null
}

function computeInlineMetrics(rect: DOMRect): InlineMetrics {
  const viewportWidth =
    typeof window !== 'undefined'
      ? window.innerWidth || document?.documentElement?.clientWidth || rect.width
      : rect.width
  const viewportHeight =
    typeof window !== 'undefined'
      ? window.innerHeight || document?.documentElement?.clientHeight || rect.height
      : rect.height

  const scaleX = clampScale(rect.width / Math.max(viewportWidth, 1))
  const scaleY = clampScale(rect.height / Math.max(viewportHeight, 1))
  const translateX = rect.left
  const translateY = rect.top

  return {
    translateX,
    translateY,
    scaleX,
    scaleY,
    width: rect.width,
    height: rect.height
  }
}

function applyInlineMetrics(metrics: InlineMetrics | null) {
  if (metrics == null) {
    if (inlineMetrics.value == null) {
      overlayCollapsedScaleX.value = 0.6
      overlayCollapsedScaleY.value = 0.6
      overlayCollapsedTranslateX.value = 0
      overlayCollapsedTranslateY.value = 0
    }
    return
  }

  overlayCollapsedScaleX.value = metrics.scaleX
  overlayCollapsedScaleY.value = metrics.scaleY
  overlayCollapsedTranslateX.value = metrics.translateX
  overlayCollapsedTranslateY.value = metrics.translateY
}

function captureInlineMetrics() {
  const rect = getInlineRect()
  if (rect == null) {
    inlineMetrics.value = null
    applyInlineMetrics(null)
    return null
  }
  const metrics = computeInlineMetrics(rect)
  inlineMetrics.value = metrics
  applyInlineMetrics(metrics)
  return metrics
}

function ensureOverlayMetrics() {
  captureInlineMetrics()
}

function updateOverlayTransformTargets() {
  const metrics = inlineMetrics.value
  if (metrics == null) return

  const runnerEl = (runnerRef.value?.$el as HTMLElement | undefined) ?? null
  const wrapper = wrapperRef.value
  if (runnerEl == null || wrapper == null) return

  const runnerRect = runnerEl.getBoundingClientRect()
  const wrapperRect = wrapper.getBoundingClientRect()
  if (runnerRect.width <= 0 || runnerRect.height <= 0 || wrapperRect.width <= 0 || wrapperRect.height <= 0) return

  const transform = overlayTransform.value
  const currentScaleX = Number.isFinite(transform.scaleX) && transform.scaleX > 0 ? transform.scaleX : 1
  const currentScaleY = Number.isFinite(transform.scaleY) && transform.scaleY > 0 ? transform.scaleY : 1

  const rawOffsetX = runnerRect.left - wrapperRect.left
  const rawOffsetY = runnerRect.top - wrapperRect.top
  const offsetX = rawOffsetX / currentScaleX
  const offsetY = rawOffsetY / currentScaleY

  const runnerWidth = runnerRect.width / currentScaleX
  const runnerHeight = runnerRect.height / currentScaleY

  const targetWidth = Math.max(metrics.width, 1)
  const targetHeight = Math.max(metrics.height, 1)

  const nextScaleX = clampScale(targetWidth / Math.max(runnerWidth, 1))
  const nextScaleY = clampScale(targetHeight / Math.max(runnerHeight, 1))

  overlayCollapsedScaleX.value = nextScaleX
  overlayCollapsedScaleY.value = nextScaleY
  overlayCollapsedTranslateX.value = metrics.translateX - nextScaleX * offsetX
  overlayCollapsedTranslateY.value = metrics.translateY - nextScaleY * offsetY
}

async function openOverlay() {
  const token = ++overlayTransitionToken
  const shouldFocusToolbar = focusToolbarOnOpen
  focusToolbarOnOpen = false

  toolbarPinned.value = false
  overlayClosing.value = false
  overlayOpening.value = true
  ensureOverlayMetrics()
  overlayTransitionSuspended.value = true
  overlayActive.value = true
  overlayVisible.value = false
  initialLoading.value = true

  await nextTick()
  if (token !== overlayTransitionToken) return

  wrapperRef.value?.focus({ preventScroll: true })
  updateOverlayTransformTargets()
  void wrapperRef.value?.getBoundingClientRect()
  overlayTransitionSuspended.value = false
  await waitForAnimationFrame()
  if (token !== overlayTransitionToken) return
  await waitForAnimationFrame()
  if (token !== overlayTransitionToken) return

  overlayVisible.value = true

  await timeout(overlayTransitionDuration)
  if (token !== overlayTransitionToken) return

  overlayOpening.value = false
  initialLoading.value = false
  await nextTick()
  if (token !== overlayTransitionToken) return

  const wrapper = wrapperRef.value
  if (shouldFocusToolbar && wrapper != null && wrapper.ownerDocument.activeElement === wrapper) {
    focusToolbar('first')
  }
}

async function closeOverlay() {
  overlayTransitionSuspended.value = false
  ensureOverlayMetrics()
  if (!overlayActive.value && !overlayVisible.value) {
    overlayClosing.value = false
    overlayOpening.value = false
    initialLoading.value = false
    captureInlineMetrics()
    return
  }

  const token = ++overlayTransitionToken
  const wrapper = wrapperRef.value
  const hadFocus = wrapper?.contains(wrapper.ownerDocument.activeElement)

  overlayClosing.value = true
  overlayOpening.value = false
  updateOverlayTransformTargets()
  overlayVisible.value = false

  await timeout(overlayTransitionDuration)
  if (token !== overlayTransitionToken) return

  overlayTransitionSuspended.value = true
  overlayActive.value = false
  overlayClosing.value = false
  overlayOpening.value = false
  initialLoading.value = false
  await nextTick()
  if (token !== overlayTransitionToken) return

  if (wrapper != null && hadFocus) {
    const { activeElement, body } = wrapper.ownerDocument
    if (activeElement === body || wrapper.contains(activeElement)) {
      const opener = fullscreenOpener
      const target =
        opener?.isConnected && !opener.matches(':disabled')
          ? opener
          : wrapper.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? wrapper
      target.focus({ preventScroll: true })
    }
  }
  fullscreenOpener = null
  captureInlineMetrics()
  await waitForAnimationFrame()
  if (token !== overlayTransitionToken) return
  overlayTransitionSuspended.value = false
}

watch(
  () => props.fullscreen,
  (value) => {
    if (value) void openOverlay()
    else void closeOverlay()
  },
  { immediate: true }
)

onMounted(() => {
  void nextTick().then(() => captureInlineMetrics())
})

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

function enterFullscreen(event: MouseEvent) {
  fullscreenOpener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  focusToolbarOnOpen = event.detail === 0
  emit('update:fullscreen', true)
}

function hideToolbar() {
  toolbarPinned.value = false
  wrapperRef.value?.focus({ preventScroll: true })
}

function closeFullscreen() {
  emit('update:fullscreen', false)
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
  <div ref="rootRef" class="project-runner-surface" :class="{ fullscreen: overlayActive }">
    <div v-if="overlayActive" class="h-full w-full"></div>
    <!-- Keep Tab navigation inside fullscreen while letting the game handle its own keys. -->
    <span v-if="overlayActive && !overlayClosing" class="sr-only" tabindex="0" @focus="focusToolbar('last')"></span>
    <div
      ref="wrapperRef"
      v-radar="{ name: 'project-runner-surface', desc: 'Container hosting project runner' }"
      class="runner-wrapper"
      tabindex="-1"
      :role="overlayActive ? 'dialog' : undefined"
      :class="{
        fullscreen: overlayActive,
        visible: overlayVisible,
        closing: overlayClosing,
        opening: overlayOpening,
        'no-transition': overlayTransitionSuspended
      }"
      :style="{
        transformOrigin: '0 0',
        '--overlay-scale-x': overlayTransform.scaleX,
        '--overlay-scale-y': overlayTransform.scaleY,
        '--overlay-translate-x': `${overlayTransform.translateX}px`,
        '--overlay-translate-y': `${overlayTransform.translateY}px`,
        '--runner-aspect-ratio': runnerAspectRatio
      }"
    >
      <div
        v-if="overlayVisible && !overlayOpening"
        ref="toolbarRef"
        class="toolbar-zone"
        :class="{ pinned: toolbarPinned }"
      >
        <button
          type="button"
          class="toolbar-reveal"
          tabindex="-1"
          :aria-label="$t({ en: 'Show fullscreen controls', zh: '显示全屏工具栏' })"
          @click="toolbarPinned = true"
        ></button>
        <div class="header">
          <div class="flex-[1_1_30%]">
            <UIButton v-if="toolbarPinned" type="neutral" @click="hideToolbar">
              {{ $t({ en: 'Hide controls', zh: '隐藏工具栏' }) }}
            </UIButton>
          </div>
          <div class="flex-[1_1_40%] truncate text-center">
            {{ project.displayName }}
          </div>
          <div
            class="flex-[1_1_30%] grid min-w-max grid-flow-col items-center justify-end justify-items-end gap-3 whitespace-nowrap"
          >
            <UIButton
              v-if="runnerState === 'initial'"
              v-radar="{ name: 'run-button', desc: 'Click to run the project in overlay' }"
              type="primary"
              icon="playHollow"
              :loading="runButtonLoading"
              @click="handleRunClick"
            >
              {{ $t({ en: 'Run', zh: '运行' }) }}
            </UIButton>
            <UIButton
              v-else
              v-radar="{
                name: 'rerun-button',
                label: $t({ en: 'Rerun', zh: '重新运行' }),
                desc: 'Click to rerun the project in overlay'
              }"
              class="fullscreen-compact-action"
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
              class="fullscreen-compact-action"
              type="neutral"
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
                    desc: 'Click to exit full screen for the running project'
                  }"
                  type="neutral"
                  shape="square"
                  icon="exitFullScreen"
                  class="fullscreen-exit"
                  :aria-label="$t({ en: 'Exit full screen', zh: '退出全屏' })"
                  @click="closeFullscreen"
                ></UIButton>
              </template>
              {{ $t({ en: 'Exit full screen', zh: '退出全屏' }) }}
            </UITooltip>
          </div>
        </div>
      </div>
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
        <div v-if="overlayActive && initialLoading && !overlayOpening" class="overlay-loading"></div>
      </div>
      <span v-if="overlayActive && !overlayClosing" class="sr-only" tabindex="0" @focus="focusToolbar('first')"></span>
    </div>
  </div>
</template>

<style scoped>
.project-runner-surface {
  position: relative;
  width: 100%;
  height: 100%;
}

.runner-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
  transition: transform 0.4s ease-in-out;
  transform-origin: 0 0;
  transform: translate3d(var(--overlay-translate-x, 0px), var(--overlay-translate-y, 0px), 0)
    scale(var(--overlay-scale-x, 1), var(--overlay-scale-y, 1));
  opacity: 1;
}

.runner-wrapper.no-transition {
  transition: none !important;
}

.runner-wrapper.fullscreen {
  --toolbar-height: 48px;
  --toolbar-min-gap: 18px;
  --toolbar-clearance: var(--toolbar-min-gap);
  container-type: size;
  position: fixed;
  z-index: 100;
  inset: 0;
  display: flex;
  flex-direction: column;
  background-color: #fff;
  opacity: 1;
  pointer-events: none;
  transition:
    transform 0.4s ease-in-out,
    background-color 0.2s ease;
}

.runner-wrapper.fullscreen .runner-area {
  padding: 0;
  background-color: var(--ui-color-grey-300);
  transition:
    padding 0.2s ease,
    background-color 0.2s ease;
}

.runner-wrapper.fullscreen.visible {
  pointer-events: auto;
}

.runner-wrapper.fullscreen.opening {
  background-color: transparent;
}

.runner-wrapper.fullscreen.opening .runner-area {
  padding: 0;
  background-color: transparent;
}

.runner-wrapper.fullscreen.opening.visible {
  background-color: #fff;
}

.runner-wrapper.fullscreen.opening.visible .runner-area {
  padding: 0;
  background-color: var(--ui-color-grey-300);
  transition-delay: 0.15s;
}

.runner-wrapper.fullscreen.closing {
  background-color: transparent;
}

.runner-wrapper.fullscreen.closing:not(.visible) .runner-area {
  background-color: transparent;
}

.runner-wrapper.fullscreen:not(.visible):not(.closing):not(.opening) .runner-area {
  padding: 0;
  background-color: transparent;
}

/* The trigger uses only the top margin, never the game iframe. */
.toolbar-zone {
  position: absolute;
  z-index: 3;
  inset: 0 0 auto;
  height: clamp(var(--toolbar-min-gap), (100cqh - min(100cqh, 100cqw / var(--runner-aspect-ratio))) / 2, 40px);
}

.toolbar-reveal {
  position: absolute;
  inset: 0;
  width: 100%;
  cursor: pointer;
}

.toolbar-reveal::after {
  content: '';
  display: block;
  width: 32px;
  height: 4px;
  margin: auto;
  border-radius: 2px;
  background-color: var(--ui-color-grey-600);
}

.runner-wrapper:has(.toolbar-zone.pinned, .toolbar-zone .header :focus-visible) {
  --toolbar-clearance: var(--toolbar-height);
}

.toolbar-zone.pinned .header,
.toolbar-zone .header:has(:focus-visible) {
  opacity: 1;
  pointer-events: auto;
}

@media (hover: hover) {
  .runner-wrapper:has(.toolbar-zone:hover) {
    --toolbar-clearance: var(--toolbar-height);
  }

  .toolbar-zone:hover .header {
    opacity: 1;
    pointer-events: auto;
  }
}

.header {
  position: absolute;
  inset: 0 0 auto;
  height: var(--toolbar-height);
  opacity: 0;
  pointer-events: none;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: clamp(8px, 2.5vw, 32px);
  font-size: 16px;
  border-bottom: 1px solid var(--ui-color-grey-400);
  color: var(--ui-color-title);
  background-color: #fff;
  box-sizing: border-box;
  overflow: hidden;
}

@container (max-width: 440px) {
  .header .fullscreen-compact-action {
    width: 32px;
    padding-inline: 0;
    justify-content: center;
  }

  .fullscreen-action-text {
    display: none;
  }
}

.runner-area {
  position: relative;
  width: 100%;
  height: 100%;
}

.runner-area .runner {
  width: 100%;
  height: 100%;
  border-radius: var(--ui-border-radius-md);
  overflow: hidden;
}

.project-runner-surface.fullscreen .runner-area {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  container-type: size;
  min-width: 0;
  min-height: 0;
  padding: 0;
  background-color: var(--ui-color-grey-300);
}

.project-runner-surface.fullscreen .runner-area .runner {
  --runner-fit-width: min(100cqw, max(0px, 100cqh - var(--toolbar-clearance)) * var(--runner-aspect-ratio));
  position: absolute;
  width: var(--runner-fit-width);
  height: auto;
  left: 50%;
  top: max(var(--toolbar-clearance), (100cqh - var(--runner-fit-width) / var(--runner-aspect-ratio)) / 2);
  translate: -50% 0;
  aspect-ratio: var(--runner-aspect-ratio);
  overflow: hidden;
}

.overlay-loading {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.1);
}
</style>
